// 언스페셜티 공개 카탈로그(AI/LLM용, CORS 허용)에서 지금 판매 중인 원두를 읽는다.
const catalogUrl = "https://api.unspecialty.com/ai/catalog.json";
const gaugeKeys = { 산미: "acidity", 바디감: "body", 발효도: "ferment" };

export function roastLevelOf(text = "") {
  if (/^\s*light/i.test(text)) return "light";
  if (/dark/i.test(text)) return "dark";
  return /medium/i.test(text) ? "medium" : "";
}

export function toBean(product, roaster = "") {
  const specs = Object.fromEntries((product.detail?.specs ?? []).map(({ label, value, entries }) =>
    [label, value ?? entries?.map((entry) => `${entry.text}${entry.ratio ? ` ${entry.ratio}%` : ""}`).join(" + ")]));
  const bean = {
    name: product.name.slice(0, 120),
    roaster: roaster.slice(0, 120),
    origin: ([specs["국가"], specs["지역"], specs["품종"], specs["가공 방식"]].filter(Boolean).join(" · ") ||
      specs["블렌드 구성"] || "").slice(0, 120),
    tastingNotes: (specs["컵 노트"] ?? product.cupNotes ?? "").slice(0, 160),
    shop: "언스페셜티",
    roastLevel: roastLevelOf(specs["로스팅"] ?? specs["로스팅 포인트"]),
  };
  for (const { label, value } of product.detail?.gauges ?? []) {
    if (gaugeKeys[label] && Number.isInteger(value) && value >= 1 && value <= 5) bean[gaugeKeys[label]] = value;
  }
  return bean;
}

export async function loadUnspecialty(fetcher = fetch) {
  const read = async (url) => {
    const response = await fetcher(url);
    if (!response.ok) throw new Error("언스페셜티 원두 목록을 불러오지 못했어요.");
    return response.json();
  };
  const catalog = await read(catalogUrl);
  const roasters = new Map(catalog.sources.map((source) => [source.productNo, source.title.replace(/^\[[^\]]*\]\s*/, "")]));
  const files = new Set(catalog.sources.flatMap((source) =>
    source.categories.filter((category) => category.slug !== "goods").map((category) => category.file)));
  const lists = await Promise.all([...files].map(async (file) => (await read(file)).products ?? []));
  return lists.flat()
    .filter((product) => product.detail?.specs?.length)
    .map((product) => toBean(product, roasters.get(product.productNo)));
}
