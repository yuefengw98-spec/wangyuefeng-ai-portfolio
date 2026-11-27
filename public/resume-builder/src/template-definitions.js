const ALL_MODULES = Object.freeze([
  "education", "internships", "projects", "skillsCertificates", "summary", "custom",
]);

function definition(config) {
  return Object.freeze({
    id: config.id,
    name: config.name,
    category: config.category || "builtin",
    categoryLabel: config.categoryLabel || "平台原生",
    editable: true,
    source: { repository: "platform-native", sourceType: "html" },
    page: {
      size: "A4",
      margin: config.margin || "13mm",
      background: config.background || "#ffffff",
    },
    header: {
      variant: config.header || "plain",
      alignment: config.headerAlign || "left",
      background: config.headerBackground || "transparent",
      divider: config.headerDivider || "line",
    },
    columns: config.columns || [{ id: "main", width: "100%", modules: [...ALL_MODULES] }],
    sectionStyle: {
      variant: config.section || "line",
      titleCase: config.titleCase || "preserve",
      accent: config.accent || "#17202d",
      soft: config.soft || "#f5f7fa",
    },
    typography: {
      cjkBody: config.cjkBody || "SimSun",
      cjkHeading: config.cjkHeading || "SimHei",
      latin: config.latin || "Times New Roman",
      nameSize: config.nameSize || "23pt",
      headingSize: config.headingSize || "12pt",
      bodySize: config.bodySize || "10.5pt",
      lineHeight: config.lineHeight || 1.42,
    },
    photo: {
      shape: config.photoShape || "rect",
      position: config.photoPosition || "header-right",
      width: config.photoWidth || "25mm",
      height: config.photoHeight || "35mm",
    },
    decorations: config.decorations || [],
    supportedModules: [...ALL_MODULES],
    layout: config.layout || "native",
    variant: config.variant || config.id,
    darkAccent: config.darkAccent ?? true,
  });
}

export const templateDefinitions = Object.freeze([
  definition({ id:"classic", name:"经典商务 · A4", accent:"#17202d", soft:"#f6f7f9", section:"line", variant:"native-classic" }),
  definition({ id:"modern", name:"现代简约 · A4", accent:"#7caed8", soft:"#edf6fd", section:"accent-line", variant:"native-modern", cjkBody:"Microsoft YaHei", latin:"Arial", photoShape:"rect" }),
  definition({ id:"editorial", name:"校招清爽 · A4", accent:"#83b9e5", soft:"#edf6fd", section:"editorial", variant:"native-editorial", cjkBody:"Microsoft YaHei", photoShape:"rect" }),
]);

export const templateDefinitionMap = new Map(templateDefinitions.map(item => [item.id, item]));
export function getTemplateDefinition(id) {
  return templateDefinitionMap.get(id) || templateDefinitionMap.get("classic");
}
