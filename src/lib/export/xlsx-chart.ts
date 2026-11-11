/**
 * Gráfico de líneas NATIVO de Excel (DrawingML `c:lineChart`) dentro de un .xlsx
 * generado con exceljs, que no escribe gráficos: se abre el paquete (JSZip) y se
 * agregan las partes que Excel espera.
 *
 *   xl/charts/chartN.xml                  el gráfico (series con referencias a celdas + caché)
 *   xl/drawings/drawingN.xml              ancla del gráfico en la hoja (o el dibujo existente del logo)
 *   xl/drawings/_rels/drawingN.xml.rels   dibujo → gráfico
 *   xl/worksheets/_rels/sheetK.xml.rels   hoja → dibujo (si la hoja aún no tenía dibujo)
 *   <drawing r:id> en la hoja y los Override de [Content_Types].xml
 *
 * Las series apuntan a rangos de la hoja: al recalcular el libro (o cambiar los
 * datos) Excel redibuja el gráfico. La caché (`numCache`) lleva los valores
 * actuales para visores que no recalculan.
 */
import JSZip from "jszip";

export interface LineSeries {
  name: string;
  /** Celda con el nombre de la serie, p. ej. 'Hoja'!$C$30 */
  nameRef: string;
  /** Rango de valores, p. ej. 'Hoja'!$C$31:$C$60 */
  valuesRef: string;
  /** Valores actuales (null = sin dato / #N/A: la línea se corta) */
  values: (number | null)[];
  /** Color hexadecimal sin «#» */
  color: string;
  dash?: "solid" | "dash" | "sysDash";
  /** Grosor en puntos */
  width?: number;
}

export interface LineChartSpec {
  /** Nombre de la hoja donde se ancla el gráfico */
  sheet: string;
  title: string;
  /** Celdas de anclaje (base 0): esquina superior izquierda y esquina inferior derecha */
  from: { col: number; row: number };
  to: { col: number; row: number };
  /** Eje X: rango de fechas (números de serie de Excel) */
  categoriesRef: string;
  categories: number[];
  categoryFormat?: string;
  series: LineSeries[];
  yAxisTitle?: string;
  yFormat?: string;
}

const NS = {
  main: "http://schemas.openxmlformats.org/spreadsheetml/2006/main",
  rel: "http://schemas.openxmlformats.org/officeDocument/2006/relationships",
  pkgRel: "http://schemas.openxmlformats.org/package/2006/relationships",
  chart: "http://schemas.openxmlformats.org/drawingml/2006/chart",
  a: "http://schemas.openxmlformats.org/drawingml/2006/main",
  xdr: "http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing",
};
const REL_TYPE = {
  drawing: `${NS.rel}/drawing`,
  chart: `${NS.rel}/chart`,
};
const CT = {
  drawing: "application/vnd.openxmlformats-officedocument.drawing+xml",
  chart: "application/vnd.openxmlformats-officedocument.drawingml.chart+xml",
};

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const unesc = (s: string) => s.replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
const attr = (tag: string, name: string) => new RegExp(`\\b${name}="([^"]*)"`).exec(tag)?.[1] ?? null;

/** Resuelve un destino relativo de una relación ("../drawings/drawing1.xml") desde la carpeta de la parte. */
function resolve(fromDir: string, target: string) {
  if (target.startsWith("/")) return target.slice(1);
  const parts = fromDir.split("/").filter(Boolean);
  for (const seg of target.split("/")) {
    if (seg === "..") parts.pop();
    else if (seg !== ".") parts.push(seg);
  }
  return parts.join("/");
}

const relsPathOf = (part: string) => {
  const i = part.lastIndexOf("/");
  return `${part.slice(0, i)}/_rels/${part.slice(i + 1)}.rels`;
};

function relationships(xml: string | null) {
  const out: { id: string; type: string; target: string }[] = [];
  for (const m of (xml ?? "").matchAll(/<Relationship\b[^>]*\/?>/g)) {
    out.push({ id: attr(m[0], "Id") ?? "", type: attr(m[0], "Type") ?? "", target: attr(m[0], "Target") ?? "" });
  }
  return out;
}

function addRelationship(xml: string | null, rel: { id: string; type: string; target: string }) {
  const tag = `<Relationship Id="${rel.id}" Type="${rel.type}" Target="${rel.target}"/>`;
  if (!xml) return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="${NS.pkgRel}">${tag}</Relationships>`;
  return xml.replace(/<\/Relationships>\s*$/, `${tag}</Relationships>`);
}

function uniqueId(existing: string[], base: string) {
  let id = base;
  for (let i = 2; existing.includes(id); i++) id = `${base}${i}`;
  return id;
}

function nextPartNumber(zip: JSZip, folder: string, prefix: string) {
  let max = 0;
  const re = new RegExp(`^${folder}/${prefix}(\\d+)\\.xml$`);
  zip.forEach((path) => {
    const m = re.exec(path);
    if (m) max = Math.max(max, Number(m[1]));
  });
  return max + 1;
}

// --- XML del gráfico ---------------------------------------------------------------

const num = (v: number) => (Number.isFinite(v) ? String(Math.round(v * 1e6) / 1e6) : "0");

function numCache(values: (number | null)[], format: string) {
  const pts = values.map((v, i) => (v == null || !Number.isFinite(v) ? "" : `<c:pt idx="${i}"><c:v>${num(v)}</c:v></c:pt>`)).join("");
  return `<c:numCache><c:formatCode>${esc(format)}</c:formatCode><c:ptCount val="${values.length}"/>${pts}</c:numCache>`;
}

const textProps = (size: number, color = "475569", bold = false) =>
  `<c:txPr><a:bodyPr/><a:lstStyle/><a:p><a:pPr><a:defRPr sz="${size}" b="${bold ? 1 : 0}"><a:solidFill><a:srgbClr val="${color}"/></a:solidFill><a:latin typeface="Arial"/></a:defRPr></a:pPr><a:endParaRPr lang="es-PE"/></a:p></c:txPr>`;

const richTitle = (text: string, size: number, color = "0A2540") =>
  `<c:title><c:tx><c:rich><a:bodyPr/><a:lstStyle/><a:p><a:pPr><a:defRPr sz="${size}" b="1"><a:solidFill><a:srgbClr val="${color}"/></a:solidFill><a:latin typeface="Arial"/></a:defRPr></a:pPr><a:r><a:rPr lang="es-PE" sz="${size}" b="1"><a:solidFill><a:srgbClr val="${color}"/></a:solidFill><a:latin typeface="Arial"/></a:rPr><a:t>${esc(text)}</a:t></a:r></a:p></c:rich></c:tx><c:overlay val="0"/></c:title>`;

export function lineChartXml(spec: LineChartSpec) {
  const catFormat = spec.categoryFormat ?? "dd/mm/yy";
  const cat = `<c:cat><c:numRef><c:f>${esc(spec.categoriesRef)}</c:f>${numCache(spec.categories, catFormat)}</c:numRef></c:cat>`;
  const series = spec.series
    .map((s, i) => {
      const w = Math.round((s.width ?? 2) * 12700);
      return (
        `<c:ser><c:idx val="${i}"/><c:order val="${i}"/>` +
        `<c:tx><c:strRef><c:f>${esc(s.nameRef)}</c:f><c:strCache><c:ptCount val="1"/><c:pt idx="0"><c:v>${esc(s.name)}</c:v></c:pt></c:strCache></c:strRef></c:tx>` +
        `<c:spPr><a:ln w="${w}" cap="rnd"><a:solidFill><a:srgbClr val="${s.color}"/></a:solidFill><a:prstDash val="${s.dash ?? "solid"}"/><a:round/></a:ln></c:spPr>` +
        `<c:marker><c:symbol val="none"/></c:marker>` +
        cat +
        `<c:val><c:numRef><c:f>${esc(s.valuesRef)}</c:f>${numCache(s.values, "#,##0.00")}</c:numRef></c:val>` +
        `<c:smooth val="0"/></c:ser>`
      );
    })
    .join("");
  const axisLine = `<c:spPr><a:noFill/><a:ln w="9525"><a:solidFill><a:srgbClr val="94A3B8"/></a:solidFill></a:ln></c:spPr>`;
  return (
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n` +
    `<c:chartSpace xmlns:c="${NS.chart}" xmlns:a="${NS.a}" xmlns:r="${NS.rel}">` +
    `<c:date1904 val="0"/><c:lang val="es-PE"/><c:roundedCorners val="0"/>` +
    `<c:chart>` +
    richTitle(spec.title, 1300) +
    `<c:autoTitleDeleted val="0"/>` +
    `<c:plotArea><c:layout/>` +
    `<c:lineChart><c:grouping val="standard"/><c:varyColors val="0"/>${series}<c:marker val="1"/><c:axId val="510001"/><c:axId val="510002"/></c:lineChart>` +
    `<c:catAx><c:axId val="510001"/><c:scaling><c:orientation val="minMax"/></c:scaling><c:delete val="0"/><c:axPos val="b"/>` +
    `<c:numFmt formatCode="${esc(catFormat)}" sourceLinked="0"/><c:majorTickMark val="out"/><c:minorTickMark val="none"/><c:tickLblPos val="low"/>` +
    axisLine +
    textProps(800) +
    `<c:crossAx val="510002"/><c:crosses val="autoZero"/><c:auto val="0"/><c:lblAlgn val="ctr"/><c:lblOffset val="100"/><c:noMultiLvlLbl val="0"/></c:catAx>` +
    `<c:valAx><c:axId val="510002"/><c:scaling><c:orientation val="minMax"/></c:scaling><c:delete val="0"/><c:axPos val="l"/>` +
    `<c:majorGridlines><c:spPr><a:ln w="6350"><a:solidFill><a:srgbClr val="E2E8F0"/></a:solidFill></a:ln></c:spPr></c:majorGridlines>` +
    (spec.yAxisTitle ? richTitle(spec.yAxisTitle, 900, "475569") : "") +
    `<c:numFmt formatCode="${esc(spec.yFormat ?? "#,##0")}" sourceLinked="0"/><c:majorTickMark val="out"/><c:minorTickMark val="none"/><c:tickLblPos val="nextTo"/>` +
    axisLine +
    textProps(800) +
    `<c:crossAx val="510001"/><c:crosses val="autoZero"/><c:crossBetween val="midCat"/></c:valAx>` +
    `<c:spPr><a:noFill/><a:ln><a:noFill/></a:ln></c:spPr>` +
    `</c:plotArea>` +
    `<c:legend><c:legendPos val="b"/><c:overlay val="0"/>${textProps(900, "1E293B")}</c:legend>` +
    `<c:plotVisOnly val="1"/><c:dispBlanksAs val="gap"/>` +
    `</c:chart>` +
    `<c:spPr><a:solidFill><a:srgbClr val="FFFFFF"/></a:solidFill><a:ln w="9525"><a:solidFill><a:srgbClr val="CBD5E1"/></a:solidFill></a:ln></c:spPr>` +
    `<c:printSettings><c:headerFooter/><c:pageMargins b="0.75" l="0.7" r="0.7" t="0.75" header="0.3" footer="0.3"/><c:pageSetup orientation="landscape"/></c:printSettings>` +
    `</c:chartSpace>`
  );
}

function anchorXml(spec: LineChartSpec, relId: string, shapeId: number) {
  const point = (p: { col: number; row: number }) => `<xdr:col>${p.col}</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>${p.row}</xdr:row><xdr:rowOff>0</xdr:rowOff>`;
  return (
    `<xdr:twoCellAnchor xmlns:xdr="${NS.xdr}" xmlns:a="${NS.a}" editAs="oneCell">` +
    `<xdr:from>${point(spec.from)}</xdr:from><xdr:to>${point(spec.to)}</xdr:to>` +
    `<xdr:graphicFrame macro=""><xdr:nvGraphicFramePr><xdr:cNvPr id="${shapeId}" name="${esc(spec.title)}"/><xdr:cNvGraphicFramePr/></xdr:nvGraphicFramePr>` +
    `<xdr:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/></xdr:xfrm>` +
    `<a:graphic><a:graphicData uri="${NS.chart}"><c:chart xmlns:c="${NS.chart}" xmlns:r="${NS.rel}" r:id="${relId}"/></a:graphicData></a:graphic>` +
    `</xdr:graphicFrame><xdr:clientData/></xdr:twoCellAnchor>`
  );
}

/** Ruta de la hoja (xl/worksheets/sheetN.xml) a partir de su nombre visible. */
async function sheetPath(zip: JSZip, name: string) {
  const workbook = (await zip.file("xl/workbook.xml")?.async("string")) ?? "";
  const rels = relationships((await zip.file("xl/_rels/workbook.xml.rels")?.async("string")) ?? null);
  for (const m of workbook.matchAll(/<sheet\b[^>]*\/?>/g)) {
    if (unesc(attr(m[0], "name") ?? "") !== name) continue;
    const rid = attr(m[0], "r:id");
    const rel = rels.find((r) => r.id === rid);
    if (rel) return resolve("xl", rel.target);
  }
  throw new Error(`Hoja «${name}» no encontrada en el libro`);
}

/** Agrega un gráfico de líneas nativo al .xlsx y devuelve el paquete nuevo. */
export async function addLineChart(xlsx: Buffer | Uint8Array, spec: LineChartSpec): Promise<Buffer> {
  const zip = await JSZip.loadAsync(xlsx);
  const sheet = await sheetPath(zip, spec.sheet);
  const sheetDir = sheet.slice(0, sheet.lastIndexOf("/"));
  const sheetRelsPath = relsPathOf(sheet);
  let sheetXml = (await zip.file(sheet)?.async("string")) ?? "";
  let sheetRels = (await zip.file(sheetRelsPath)?.async("string")) ?? null;
  let contentTypes = (await zip.file("[Content_Types].xml")?.async("string")) ?? "";

  // 1. Dibujo de la hoja: el existente (logo) o uno nuevo
  let drawingPath: string;
  const existing = /<drawing\b[^>]*\/>/.exec(sheetXml);
  if (existing) {
    const rid = attr(existing[0], "r:id");
    const rel = relationships(sheetRels).find((r) => r.id === rid);
    if (!rel) throw new Error("Relación del dibujo de la hoja no encontrada");
    drawingPath = resolve(sheetDir, rel.target);
  } else {
    drawingPath = `xl/drawings/drawing${nextPartNumber(zip, "xl/drawings", "drawing")}.xml`;
    zip.file(drawingPath, `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<xdr:wsDr xmlns:xdr="${NS.xdr}" xmlns:a="${NS.a}"></xdr:wsDr>`);
    contentTypes = contentTypes.replace(/<\/Types>\s*$/, `<Override PartName="/${drawingPath}" ContentType="${CT.drawing}"/></Types>`);
    const rid = uniqueId(relationships(sheetRels).map((r) => r.id), "rIdDrawing");
    sheetRels = addRelationship(sheetRels, { id: rid, type: REL_TYPE.drawing, target: `../drawings/${drawingPath.split("/").pop()}` });
    if (!/<worksheet\b[^>]*xmlns:r=/.test(sheetXml)) sheetXml = sheetXml.replace(/<worksheet\b/, `<worksheet xmlns:r="${NS.rel}"`);
    // Orden del esquema: <drawing> va antes de legacyDrawing, picture, oleObjects, tableParts y extLst
    const tag = `<drawing r:id="${rid}"/>`;
    const before = /<(legacyDrawing|legacyDrawingHF|drawingHF|picture|oleObjects|controls|webPublishItems|tableParts|extLst)\b|<\/worksheet>/.exec(sheetXml);
    if (!before) throw new Error("Hoja sin cierre </worksheet>");
    sheetXml = sheetXml.slice(0, before.index) + tag + sheetXml.slice(before.index);
    zip.file(sheet, sheetXml);
    zip.file(sheetRelsPath, sheetRels);
  }

  // 2. Parte del gráfico
  const chartPath = `xl/charts/chart${nextPartNumber(zip, "xl/charts", "chart")}.xml`;
  zip.file(chartPath, lineChartXml(spec));
  contentTypes = contentTypes.replace(/<\/Types>\s*$/, `<Override PartName="/${chartPath}" ContentType="${CT.chart}"/></Types>`);

  // 3. Dibujo → gráfico y ancla
  const drawingRelsPath = relsPathOf(drawingPath);
  const drawingRels = (await zip.file(drawingRelsPath)?.async("string")) ?? null;
  const chartRelId = uniqueId(relationships(drawingRels).map((r) => r.id), "rIdChart");
  zip.file(drawingRelsPath, addRelationship(drawingRels, { id: chartRelId, type: REL_TYPE.chart, target: `../charts/${chartPath.split("/").pop()}` }));
  const drawingXml = (await zip.file(drawingPath)?.async("string")) ?? "";
  const ids = [...drawingXml.matchAll(/<(?:\w+:)?cNvPr\b[^>]*\bid="(\d+)"/g)].map((m) => Number(m[1]));
  const close = /<\/(?:\w+:)?wsDr>\s*$/.exec(drawingXml);
  if (!close) throw new Error("Dibujo de la hoja sin cierre </xdr:wsDr>");
  zip.file(drawingPath, drawingXml.slice(0, close.index) + anchorXml(spec, chartRelId, Math.max(1, ...ids) + 1) + drawingXml.slice(close.index));

  zip.file("[Content_Types].xml", contentTypes);
  return zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE", compressionOptions: { level: 6 } });
}
