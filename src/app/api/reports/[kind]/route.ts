import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { fail, json, requirePermission } from "@/lib/api-auth";
import { hasPermission } from "@/lib/auth/permissions";
import {
  siteReport, machinePerformance, dumperPerformance, expenseBreakdown,
  incomeStatement, trialBalance, cashFlow, partyBalances, siteComparison,
} from "@/lib/reports/queries";
import { exportReportPdf, exportReportXlsx, exportReportDocx, type ReportDoc } from "@/lib/reports/export";
import { todayISO } from "@/lib/money";

export const dynamic = "force-dynamic";

const KINDS = [
  "site", "machines", "dumpers", "expenses", "income-statement",
  "trial-balance", "cashflow", "suppliers", "customers", "comparison",
] as const;
type Kind = (typeof KINDS)[number];

function isKind(v: string): v is Kind {
  return (KINDS as readonly string[]).includes(v);
}

const LABELS: Record<Kind, string> = {
  site: "Site Report", machines: "Excavator Performance", dumpers: "Dumper Performance",
  expenses: "Expense Breakdown", "income-statement": "Income Statement",
  "trial-balance": "Trial Balance", cashflow: "Cash Flow Report",
  suppliers: "Supplier Balances", customers: "Customer Balances", comparison: "Site Comparison",
};

// GET /api/reports/[kind]?siteId&from&to&format=json|pdf|xlsx|docx
export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ kind: string }> }
) {
  const guard = await requirePermission("reports.view");
  if ("response" in guard) return guard.response;
  const { user } = guard;
  const { kind } = await params;
  if (!isKind(kind)) return fail("Unknown report kind", 404);

  // Financial statements need accounting.view (brief Part 3 example)
  if ((kind === "trial-balance" || kind === "income-statement") && !hasPermission(user, "accounting.view")) {
    return fail("Permission denied: accounting.view", 403);
  }

  const sp = req.nextUrl.searchParams;
  const from = sp.get("from") ?? todayISO().slice(0, 8) + "01";
  const to = sp.get("to") ?? todayISO();
  const siteId = sp.get("siteId") ?? undefined;
  const format = (sp.get("format") ?? "json") as "json" | "pdf" | "xlsx" | "docx";

  // site scope check
  if (siteId) {
    const site = await db.site.findFirst({ where: { id: siteId, orgId: user.orgId } });
    if (!site) return fail("Site not found", 404);
  }

  let result: Awaited<ReturnType<typeof siteReport>> | Awaited<ReturnType<typeof machinePerformance>> | Awaited<ReturnType<typeof dumperPerformance>> | Awaited<ReturnType<typeof expenseBreakdown>> | Awaited<ReturnType<typeof incomeStatement>> | Awaited<ReturnType<typeof trialBalance>> | Awaited<ReturnType<typeof cashFlow>> | Awaited<ReturnType<typeof partyBalances>> | Awaited<ReturnType<typeof siteComparison>>;

  switch (kind) {
    case "site": {
      if (!siteId) return fail("siteId required for site report");
      result = await siteReport(user.orgId, siteId, from, to);
      break;
    }
    case "machines": result = await machinePerformance(user.orgId, from, to, siteId); break;
    case "dumpers": result = await dumperPerformance(user.orgId, from, to, siteId); break;
    case "expenses": result = await expenseBreakdown(user.orgId, from, to, siteId); break;
    case "income-statement": result = await incomeStatement(user.orgId, from, to, siteId); break;
    case "trial-balance": result = await trialBalance(user.orgId); break;
    case "cashflow": result = await cashFlow(user.orgId, from, to); break;
    case "suppliers": result = await partyBalances(user.orgId, "PAYABLE"); break;
    case "customers": result = await partyBalances(user.orgId, "RECEIVABLE"); break;
    case "comparison": result = await siteComparison(user.orgId, from, to); break;
  }

  const siteName = siteId ? (await db.site.findFirst({ where: { id: siteId } }))?.name : undefined;
  const doc: ReportDoc = {
    title: LABELS[kind],
    subtitle: `${from} to ${to}${siteName ? ` — ${siteName}` : ""}`,
    meta: {
      "Generated": new Date().toISOString().slice(0, 16).replace("T", " "),
      "Records": result.empty ? "No records in this period" : "From recorded AM&M data",
    },
    sections: result.sections,
  };

  if (format === "json") {
    return json({ ...result, title: doc.title, subtitle: doc.subtitle });
  }

  if (format === "pdf") {
    const bytes = await exportReportPdf(doc);
    return fileResponse(bytes, `AM&M_${LABELS[kind].replace(/\s+/g, "-")}_${from}_${to}.pdf`, "application/pdf");
  }
  if (format === "xlsx") {
    const buf = await exportReportXlsx(doc);
    return fileResponse(new Uint8Array(buf), `AM&M_${LABELS[kind].replace(/\s+/g, "-")}_${from}_${to}.xlsx`, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
  }
  const buf = await exportReportDocx(doc);
  return fileResponse(new Uint8Array(buf), `AM&M_${LABELS[kind].replace(/\s+/g, "-")}_${from}_${to}.docx`, "application/vnd.openxmlformats-officedocument.wordprocessingml.document");
}

function fileResponse(bytes: Uint8Array, filename: string, mime: string) {
  return new Response(bytes as unknown as BodyInit, {
    headers: {
      "Content-Type": mime,
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "no-store",
    },
  });
}
