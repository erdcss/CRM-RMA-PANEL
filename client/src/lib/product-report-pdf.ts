import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";
import { ORDER_BUCKET_LABELS, reportTotals, type OrderBucket, type ProductRow } from "@shared/product-report";
import { GROUPS, cell, count, money } from "./product-report-columns";

export type ReportPdfInput = {
  from: string; to: string; storeName: string; filterLabel: string; generatedAt: string;
  products: ProductRow[]; visitors: number; cartTrackingSince: string | null;
  orderSummary: Record<OrderBucket, { count: number; amount: number }>;
  returnSummary: { total: number; pending: number; approved: number; rejected: number };
  cancelRequestedOrders: number; preparingOrders: number; shippedOrders: number;
};
const date = (day: string) => day.split("-").reverse().join(".");

export async function renderProductReportPdf(input: ReportPdfInput, registerFonts: (pdf: jsPDF) => Promise<void>) {
  const pdf = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4", compress: true, putOnlyUsedFonts: true });
  await registerFonts(pdf);
  const width = pdf.internal.pageSize.getWidth(), height = pdf.internal.pageSize.getHeight(), margin = 10;
  const styles = { font: "InvoiceUnicode", fontSize: 7.5, cellPadding: 1.4, textColor: 25, lineColor: 210, lineWidth: 0.1 } as const;
  const head = { fillColor: [20, 33, 61] as [number, number, number], textColor: 255, fontStyle: "bold" as const };
  let y = 0;
  const title = (text: string, size: number, at: number) => {
    pdf.setFont("InvoiceUnicode", "bold"); pdf.setFontSize(size); pdf.setTextColor(20); pdf.text(text, margin, at);
  };
  const table = (columns: string[], body: string[][], options: Record<string, unknown> = {}) => {
    autoTable(pdf, {
      startY: y, head: [columns], body, theme: "grid", styles, headStyles: head,
      margin: { left: margin, right: margin, top: 14, bottom: 12 }, rowPageBreak: "avoid", ...options,
    });
    y = (pdf as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 6;
  };

  title("Ürün Raporu", 16, 14);
  pdf.setFont("InvoiceUnicode", "normal"); pdf.setFontSize(8.5); pdf.setTextColor(80);
  pdf.text(`${date(input.from)} – ${date(input.to)} · Mağaza: ${input.storeName} · Ürün filtresi: ${input.filterLabel} · ${input.products.length} ürün`, margin, 20);
  pdf.text("Oluşturulma: " + new Date(input.generatedAt).toLocaleString("tr-TR", { timeZone: "Europe/Istanbul" }), width - margin, 20, { align: "right" });
  y = 25;

  const totals = reportTotals(input.products);
  table(["Görüntüleme", "Ziyaretçi (tüm ürünler)", "Sepete ekleme", "Satılan B2B adet", "B2B ciro", "Mağaza satış adedi", "Mağaza ciro", "Teslim alınan iade"], [[
    count(totals.views), count(input.visitors), count(totals.cartAdds), count(totals.soldUnits), money(totals.revenue),
    count(totals.storeSoldQty), money(totals.storeRevenue), count(totals.returnedUnits),
  ]], { styles: { ...styles, fontSize: 9, halign: "center" } });

  title("B2B sipariş durumları (seçili tarihteki tüm siparişler)", 10, y); y += 2;
  table(["Durum", "Sipariş", "Tutar"], [
    ...(Object.keys(ORDER_BUCKET_LABELS) as OrderBucket[]).map(k => [ORDER_BUCKET_LABELS[k], count(input.orderSummary[k].count), money(input.orderSummary[k].amount)]),
    ["Hazırlanıyor", count(input.preparingOrders), "—"], ["Sevk edildi", count(input.shippedOrders), "—"], ["İptal talebi", count(input.cancelRequestedOrders), "—"],
    ["İade talebi (bekleyen / onaylı / red)", `${input.returnSummary.total} (${input.returnSummary.pending} / ${input.returnSummary.approved} / ${input.returnSummary.rejected})`, "—"],
  ], { tableWidth: 140 });

  for (const group of GROUPS) {
    if (y > height - 45) { pdf.addPage(); y = 14; }
    title(group.label, 10, y); y += 2;
    table(["Ürün", "Stok kodu", ...group.columns.map(c => c.label)],
      input.products.map(row => [row.name, row.sku || "—", ...group.columns.map(c => cell(row, c.key))]),
      {
        columnStyles: {
          0: { cellWidth: 70 }, 1: { cellWidth: 25 },
          ...Object.fromEntries(group.columns.map((_, i) => [i + 2, { halign: "right" }])),
        },
      });
  }

  const note = "Sepete ekleme müşteri başına günde bir kez sayılır" +
    (input.cartTrackingSince ? ` ve ${date(input.cartTrackingSince)} tarihinden itibaren kaydedilir` : "") +
    ". Mobil görüntüleme kayıtları 90 gün saklanır. Mağaza satışlarına B2B siparişinden kesilen faturalar dahil değildir.";
  if (y > height - 18) { pdf.addPage(); y = 14; }
  pdf.setFont("InvoiceUnicode", "normal"); pdf.setFontSize(7.5); pdf.setTextColor(90);
  pdf.text(pdf.splitTextToSize(note, width - 2 * margin) as string[], margin, y);

  const pages = pdf.getNumberOfPages();
  for (let page = 1; page <= pages; page++) {
    pdf.setPage(page); pdf.setFont("InvoiceUnicode", "normal"); pdf.setFontSize(7); pdf.setTextColor(120);
    pdf.text(`Sayfa ${page} / ${pages}`, width - margin, height - 5, { align: "right" });
  }
  return pdf;
}
