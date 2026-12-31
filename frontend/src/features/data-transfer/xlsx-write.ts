/**
 * Writes a one-sheet .xlsx import template: a bold, frozen header row, column
 * widths, a hint when a cell is selected, dropdowns for fixed choices and
 * date-formatted date columns. Stored (uncompressed) ZIP: a template is tiny.
 */
import { columnName } from './xlsx';
import { escapeXml } from './xml';
import { zipStore } from './zip';

export interface XlsxTemplateColumn {
  header: string;
  /** Shown by Excel when a cell in the column is selected. */
  hint?: string;
  /** Allowed values, offered as an in-cell dropdown when Excel can hold them inline. */
  choices?: readonly string[];
  /** Formats the column as dates (yyyy-mm-dd) and warns about values that aren't dates. */
  date?: boolean;
}

const MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const PKG_REL = 'http://schemas.openxmlformats.org/package/2006/relationships';
const XML_HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';

const STYLE_HEADER = 1;
const STYLE_DATE = 2;

/** Excel's limits on data validation text. */
const clip = (text: string, max: number) => (text.length > max ? `${text.slice(0, max - 1)}…` : text);

/** An inline list formula, or null when Excel can't hold these values inline (commas, quotes, > 255 chars). */
function inlineList(choices: readonly string[]): string | null {
  if (!choices.length || choices.some((c) => !c || c.includes(',') || c.includes('"'))) return null;
  const joined = choices.join(',');
  return joined.length <= 250 ? `"${joined}"` : null;
}

/** A valid sheet name: at most 31 characters, none of : \ / ? * [ ]. */
export function sheetName(name: string): string {
  return clip(name.replace(/[:\\/?*[\]]/g, ' ').trim() || 'Sheet1', 31);
}

export function buildXlsxTemplate(
  title: string,
  columns: readonly XlsxTemplateColumn[],
  { rows = 5000 }: { rows?: number } = {},
): Uint8Array {
  const last = columnName(Math.max(1, columns.length));
  const lastRow = rows + 1;

  const cols = columns
    .map((c, i) => {
      const width = Math.min(48, Math.max(12, c.header.length + 4, c.date ? 14 : 0));
      return `<col min="${i + 1}" max="${i + 1}" width="${width}" customWidth="1"${c.date ? ` style="${STYLE_DATE}"` : ''}/>`;
    })
    .join('');
  const header = columns
    .map(
      (c, i) =>
        `<c r="${columnName(i + 1)}1" s="${STYLE_HEADER}" t="inlineStr"><is><t>${escapeXml(c.header)}</t></is></c>`,
    )
    .join('');

  const validations = columns.flatMap((c, i) => {
    const ref = `${columnName(i + 1)}2:${columnName(i + 1)}${lastRow}`;
    const prompt = c.hint
      ? ` showInputMessage="1" promptTitle="${escapeXml(clip(c.header, 32))}" prompt="${escapeXml(clip(c.hint, 255))}"`
      : '';
    const list = c.choices ? inlineList(c.choices) : null;
    if (list) {
      return [
        `<dataValidation type="list" allowBlank="1" showErrorMessage="1"${prompt} errorTitle="${escapeXml(clip(c.header, 32))}" error="${escapeXml(clip('Pick one of the values in the list.', 225))}" sqref="${ref}"><formula1>${escapeXml(list)}</formula1></dataValidation>`,
      ];
    }
    if (c.date) {
      return [
        `<dataValidation type="date" operator="greaterThan" allowBlank="1" showErrorMessage="1" errorStyle="warning"${prompt} errorTitle="Date expected" error="Enter a date, for example 2026-03-31." sqref="${ref}"><formula1>1</formula1></dataValidation>`,
      ];
    }
    return prompt ? [`<dataValidation allowBlank="1"${prompt} sqref="${ref}"/>`] : [];
  });

  const sheet =
    `${XML_HEAD}<worksheet xmlns="${MAIN}" xmlns:r="${REL}">` +
    `<dimension ref="A1:${last}1"/>` +
    '<sheetViews><sheetView tabSelected="1" workbookViewId="0">' +
    '<pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/>' +
    '<selection pane="bottomLeft" activeCell="A2" sqref="A2"/>' +
    '</sheetView></sheetViews>' +
    '<sheetFormatPr defaultRowHeight="15"/>' +
    (cols ? `<cols>${cols}</cols>` : '') +
    `<sheetData><row r="1">${header}</row></sheetData>` +
    (validations.length
      ? `<dataValidations count="${validations.length}">${validations.join('')}</dataValidations>`
      : '') +
    '</worksheet>';

  const styles =
    `${XML_HEAD}<styleSheet xmlns="${MAIN}">` +
    '<numFmts count="1"><numFmt numFmtId="164" formatCode="yyyy-mm-dd"/></numFmts>' +
    '<fonts count="2">' +
    '<font><sz val="11"/><name val="Calibri"/><family val="2"/></font>' +
    '<font><b/><sz val="11"/><name val="Calibri"/><family val="2"/></font>' +
    '</fonts>' +
    '<fills count="3">' +
    '<fill><patternFill patternType="none"/></fill>' +
    '<fill><patternFill patternType="gray125"/></fill>' +
    '<fill><patternFill patternType="solid"><fgColor rgb="FFEEF0FF"/><bgColor indexed="64"/></patternFill></fill>' +
    '</fills>' +
    '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>' +
    '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
    '<cellXfs count="3">' +
    '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>' +
    '<xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/>' +
    '<xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>' +
    '</cellXfs>' +
    '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>' +
    '</styleSheet>';

  const workbook =
    `${XML_HEAD}<workbook xmlns="${MAIN}" xmlns:r="${REL}">` +
    '<bookViews><workbookView activeTab="0"/></bookViews>' +
    `<sheets><sheet name="${escapeXml(sheetName(title))}" sheetId="1" r:id="rId1"/></sheets>` +
    '</workbook>';

  const contentTypes =
    `${XML_HEAD}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
    '<Default Extension="xml" ContentType="application/xml"/>' +
    '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
    '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>' +
    '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
    '</Types>';

  const rootRels =
    `${XML_HEAD}<Relationships xmlns="${PKG_REL}">` +
    `<Relationship Id="rId1" Type="${REL}/officeDocument" Target="xl/workbook.xml"/>` +
    '</Relationships>';

  const bookRels =
    `${XML_HEAD}<Relationships xmlns="${PKG_REL}">` +
    `<Relationship Id="rId1" Type="${REL}/worksheet" Target="worksheets/sheet1.xml"/>` +
    `<Relationship Id="rId2" Type="${REL}/styles" Target="styles.xml"/>` +
    '</Relationships>';

  const encode = (text: string) => new TextEncoder().encode(text);
  return zipStore([
    { name: '[Content_Types].xml', data: encode(contentTypes) },
    { name: '_rels/.rels', data: encode(rootRels) },
    { name: 'xl/workbook.xml', data: encode(workbook) },
    { name: 'xl/_rels/workbook.xml.rels', data: encode(bookRels) },
    { name: 'xl/styles.xml', data: encode(styles) },
    { name: 'xl/worksheets/sheet1.xml', data: encode(sheet) },
  ]);
}
