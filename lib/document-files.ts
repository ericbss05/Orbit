import {
    AlignmentType, Document, HeadingLevel, Packer, Paragraph, Table, TableCell, TableRow, TextRun, WidthType,
} from "docx";
import ExcelJS from "exceljs";

/** Génération de fichiers par les agents : Markdown, texte, CSV, JSON, HTML, Word (.docx) et Excel (.xlsx). */

export const WRITABLE_EXTENSIONS = ["md", "txt", "csv", "json", "html", "docx", "xlsx"] as const;
export type WritableExtension = (typeof WRITABLE_EXTENSIONS)[number];

const MIME: Record<WritableExtension, string> = {
    md: "text/markdown",
    txt: "text/plain",
    csv: "text/csv",
    json: "application/json",
    html: "text/html",
    docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
};

export const extensionOf = (fileName: string) => fileName.split(".").pop()?.toLowerCase() ?? "";
export const isWritable = (ext: string): ext is WritableExtension => (WRITABLE_EXTENSIONS as readonly string[]).includes(ext);

/** Nom de fichier sûr (sans chemin ni caractères interdits). */
export function safeFileName(name: string) {
    const cleaned = name.trim().replace(/[\\/:*?"<>|\u0000-\u001f]+/g, " ").replace(/\s+/g, " ").slice(0, 120);
    return cleaned || "Document";
}

/* ----------------------------- Word (.docx) ----------------------------- */

/** Gras / italique en ligne : **gras**, *italique*, `code`. */
function inlineRuns(text: string): TextRun[] {
    const runs: TextRun[] = [];
    const pattern = /(\*\*[^*]+\*\*|\*[^*]+\*|`[^`]+`)/g;
    let last = 0;
    for (const match of text.matchAll(pattern)) {
        if (match.index! > last) runs.push(new TextRun(text.slice(last, match.index)));
        const token = match[0];
        if (token.startsWith("**")) runs.push(new TextRun({ text: token.slice(2, -2), bold: true }));
        else if (token.startsWith("`")) runs.push(new TextRun({ text: token.slice(1, -1), font: "Consolas" }));
        else runs.push(new TextRun({ text: token.slice(1, -1), italics: true }));
        last = match.index! + token.length;
    }
    if (last < text.length) runs.push(new TextRun(text.slice(last)));
    return runs.length > 0 ? runs : [new TextRun("")];
}

const HEADINGS = [HeadingLevel.HEADING_1, HeadingLevel.HEADING_2, HeadingLevel.HEADING_3, HeadingLevel.HEADING_4, HeadingLevel.HEADING_5, HeadingLevel.HEADING_6];

/** Markdown simple → Word : titres, listes, tableaux, gras/italique, paragraphes. */
async function markdownToDocx(markdown: string): Promise<Uint8Array> {
    const lines = markdown.replace(/\r\n/g, "\n").split("\n");
    const blocks: (Paragraph | Table)[] = [];
    let i = 0;

    while (i < lines.length) {
        const line = lines[i];

        if (!line.trim()) { i++; continue; }

        const heading = /^(#{1,6})\s+(.*)$/.exec(line);
        if (heading) {
            blocks.push(new Paragraph({ heading: HEADINGS[heading[1].length - 1], children: inlineRuns(heading[2]) }));
            i++;
            continue;
        }

        // Tableau : lignes « | a | b | » (la ligne de séparation --- est ignorée).
        if (/^\s*\|.*\|\s*$/.test(line)) {
            const rows: string[][] = [];
            while (i < lines.length && /^\s*\|.*\|\s*$/.test(lines[i])) {
                if (!/^\s*\|[\s:|-]+\|\s*$/.test(lines[i])) rows.push(lines[i].trim().slice(1, -1).split("|").map((c) => c.trim()));
                i++;
            }
            if (rows.length > 0) {
                blocks.push(new Table({
                    width: { size: 100, type: WidthType.PERCENTAGE },
                    rows: rows.map((cells, r) => new TableRow({
                        children: cells.map((cell) => new TableCell({
                            children: [new Paragraph({ children: r === 0 ? [new TextRun({ text: cell, bold: true })] : inlineRuns(cell) })],
                        })),
                    })),
                }));
                blocks.push(new Paragraph(""));
            }
            continue;
        }

        const bullet = /^\s*[-*+]\s+(.*)$/.exec(line);
        if (bullet) {
            blocks.push(new Paragraph({ bullet: { level: 0 }, children: inlineRuns(bullet[1]) }));
            i++;
            continue;
        }

        const numbered = /^\s*(\d+)[.)]\s+(.*)$/.exec(line);
        if (numbered) {
            blocks.push(new Paragraph({ children: inlineRuns(`${numbered[1]}. ${numbered[2]}`), indent: { left: 360 } }));
            i++;
            continue;
        }

        // Paragraphe : lignes consécutives réunies.
        const paragraph: string[] = [line.trim()];
        i++;
        while (i < lines.length && lines[i].trim() && !/^(#{1,6}\s|\s*[-*+]\s|\s*\d+[.)]\s|\s*\|)/.test(lines[i])) paragraph.push(lines[i++].trim());
        blocks.push(new Paragraph({ alignment: AlignmentType.LEFT, spacing: { after: 120 }, children: inlineRuns(paragraph.join(" ")) }));
    }

    const doc = new Document({ sections: [{ children: blocks.length > 0 ? blocks : [new Paragraph("")] }] });
    return new Uint8Array(await Packer.toBuffer(doc));
}

/* ----------------------------- Excel (.xlsx) ----------------------------- */

export type SheetInput = { name: string; rows: string[][] };

/** Une cellule texte devient un nombre ou une formule quand elle en a l'allure. */
function toCell(value: string): string | number | { formula: string } {
    const v = value.trim();
    if (v.startsWith("=") && v.length > 1) return { formula: v.slice(1) };
    if (/^-?\d+([.,]\d+)?$/.test(v)) return Number(v.replace(",", "."));
    return value;
}

async function sheetsToXlsx(sheets: SheetInput[]): Promise<Uint8Array> {
    const workbook = new ExcelJS.Workbook();
    const used = new Set<string>();
    for (const [index, sheet] of sheets.entries()) {
        // Excel : 31 caractères max, pas de []:*?/\ , noms uniques.
        let name = sheet.name.replace(/[\[\]:*?/\\]/g, " ").trim().slice(0, 31) || `Feuille ${index + 1}`;
        while (used.has(name.toLowerCase())) name = `${name.slice(0, 28)} ${used.size + 1}`;
        used.add(name.toLowerCase());

        const ws = workbook.addWorksheet(name);
        for (const row of sheet.rows) ws.addRow(row.map(toCell) as ExcelJS.CellValue[]);
        // La première ligne sert d'en-tête : gras, figée, colonnes à la bonne largeur.
        if (sheet.rows.length > 0) {
            ws.getRow(1).font = { bold: true };
            ws.views = [{ state: "frozen", ySplit: 1 }];
        }
        ws.columns.forEach((column, c) => {
            const longest = Math.max(...sheet.rows.map((r) => (r[c] ?? "").length), 8);
            column.width = Math.min(longest + 2, 60);
        });
    }
    return new Uint8Array(await workbook.xlsx.writeBuffer());
}

const cellText = (v: unknown): string => {
    if (v == null) return "";
    if (typeof v === "object" && "formula" in (v as object)) {
        const { result, formula } = v as { result?: unknown; formula: string };
        return result != null ? String(result) : `=${formula}`;
    }
    if (v instanceof Date) return v.toISOString().slice(0, 10);
    if (typeof v === "object" && "richText" in (v as object)) return (v as { richText: { text: string }[] }).richText.map((r) => r.text).join("");
    if (typeof v === "object" && "text" in (v as object)) return String((v as { text: unknown }).text ?? "");
    return String(v);
};

/** Feuilles d'un classeur .xlsx en tableaux de texte (aperçu : 300 lignes et 30 colonnes au plus par feuille). */
export async function xlsxToSheets(bytes: Uint8Array): Promise<{ name: string; rows: string[][]; truncated: boolean }[]> {
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(bytes as unknown as ArrayBuffer);
    const sheets: { name: string; rows: string[][]; truncated: boolean }[] = [];
    workbook.eachSheet((sheet) => {
        const rows: string[][] = [];
        let truncated = false;
        sheet.eachRow((row, index) => {
            if (index > 300) { truncated = true; return; }
            rows.push((row.values as unknown[]).slice(1, 31).map(cellText));
        });
        sheets.push({ name: sheet.name, rows, truncated });
    });
    return sheets;
}

/** Texte d'un classeur .xlsx (une section par feuille), pour l'indexer et le lire. */
export async function xlsxToText(bytes: Uint8Array): Promise<string> {
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(bytes as unknown as ArrayBuffer);
    const parts: string[] = [];
    workbook.eachSheet((sheet) => {
        const rows: string[] = [];
        sheet.eachRow((row) => {
            const values = (row.values as unknown[]).slice(1).map((v) => {
                if (v == null) return "";
                // Formule : son résultat s'il est calculé, sinon la formule elle-même.
                if (typeof v === "object" && v && "formula" in v) {
                    const { result, formula } = v as { result?: unknown; formula: string };
                    return result != null ? String(result) : `=${formula}`;
                }
                if (v instanceof Date) return v.toISOString().slice(0, 10);
                if (typeof v === "object" && v && "text" in v) return String((v as { text: unknown }).text ?? "");
                return String(v);
            });
            rows.push(values.join(" | "));
        });
        parts.push(`## ${sheet.name}\n${rows.join("\n")}`);
    });
    return parts.join("\n\n");
}

/* --------------------------------- Entrée --------------------------------- */

export async function buildFile(p: { fileName: string; text: string | null; sheets: SheetInput[] | null }) {
    const name = safeFileName(p.fileName);
    const ext = extensionOf(name);
    if (!isWritable(ext)) throw new Error(`Unsupported file type ".${ext}". Use ${WRITABLE_EXTENSIONS.map((e) => "." + e).join(", ")}.`);

    let bytes: Uint8Array;
    if (ext === "xlsx") {
        if (!p.sheets || p.sheets.length === 0) throw new Error("An .xlsx file needs `sheets` (name + rows of cells).");
        bytes = await sheetsToXlsx(p.sheets);
    } else {
        if (!p.text?.trim()) throw new Error(`A .${ext} file needs \`text\`.`);
        if (ext === "json") {
            try { JSON.parse(p.text); } catch { throw new Error("`text` is not valid JSON."); }
        }
        bytes = ext === "docx" ? await markdownToDocx(p.text) : new TextEncoder().encode(p.text);
    }
    return { name, mime: MIME[ext], bytes };
}
