import assert from "node:assert/strict";
import test from "node:test";
import { makeBean } from "../data.mjs";
import { aiPrompt, parseAiRanking, rankRecipes, recipeNumber, recipes } from "../recipes.mjs";
import { roastLevelOf, toBean } from "../unspecialty.mjs";

const base = { id: "b", name: "테스트", roastDate: "2026-12-01" };

test("맛 프로필은 값이 있을 때만 저장해 이전 백업과 모양이 같다", () => {
  assert.deepEqual(Object.keys(makeBean(base)).sort(), ["id", "name", "origin", "roastDate", "roaster", "shop", "tastingNotes"]);
  const bean = makeBean({ ...base, roastLevel: "light", acidity: "4", body: "", ferment: 2 });
  assert.equal(bean.roastLevel, "light");
  assert.equal(bean.acidity, 4);
  assert.equal(bean.ferment, 2);
  assert.ok(!("body" in bean));
  assert.throws(() => makeBean({ ...base, roastLevel: "blonde" }));
  assert.throws(() => makeBean({ ...base, acidity: 6 }));
  assert.equal(makeBean({ ...base, weight: "200" }).weight, 200);
  assert.throws(() => makeBean({ ...base, weight: -1 }));
});

test("언스페셜티 상품을 원두 정보로 바꾼다", () => {
  assert.equal(roastLevelOf("Light #92 / IMF RM6"), "light");
  assert.equal(roastLevelOf("Medium Dark #80"), "dark");
  assert.equal(roastLevelOf("Medium Light"), "medium");
  const bean = toBean({
    name: "#267 과테말라 핀카 로즈마 시드라 워시드",
    detail: {
      specs: [
        { label: "컵 노트", value: "플로럴, 살구" }, { label: "로스팅", value: "Light #92" },
        { label: "국가", value: "Guatemala" }, { label: "가공 방식", value: "Washed" },
      ],
      gauges: [{ label: "산미", value: 3, max: 5 }, { label: "바디감", value: 2, max: 5 }, { label: "발효도", value: 9, max: 5 }],
    },
  }, "클라리멘토");
  assert.equal(bean.origin, "Guatemala · Washed");
  assert.equal(bean.roastLevel, "light");
  assert.equal(bean.acidity, 3);
  assert.ok(!("ferment" in bean));
  assert.doesNotThrow(() => makeBean({ ...bean, id: "x", roastDate: "2026-12-01" }));
  const blend = toBean({ name: "블렌드", detail: { specs: [
    { label: "로스팅 포인트", value: "Light #88" },
    { label: "블렌드 구성", entries: [{ text: "Ethiopia A Washed", ratio: 60 }, { text: "Colombia B", ratio: 40 }] },
  ] } });
  assert.equal(blend.roastLevel, "light");
  assert.equal(blend.origin, "Ethiopia A Washed 60% + Colombia B 40%");
});

test("로스팅이 맞는 레시피가 위로 오고, AI 순위 줄은 유효한 번호만 읽는다", () => {
  const light = recipes.find((recipe) => recipe.roasts?.includes("light") && !recipe.roasts.includes("dark"));
  const dark = recipes.find((recipe) => recipe.roasts?.includes("dark") && !recipe.roasts.includes("light"));
  assert.ok(light && dark);
  {
    const order = rankRecipes({ roastLevel: "dark" }, [light, dark]).map((item) => item.recipe);
    assert.deepEqual(order, [dark, light]);
  }
  assert.deepEqual(parseAiRanking("설명\n순위: 2, 1, 2, 9999, 0"), [2, 1]);
  assert.deepEqual(parseAiRanking("순위 없음"), []);
  const prompt = aiPrompt({ name: "테스트", roastLevel: "light", acidity: 5 }, recipes.slice(0, 2));
  assert.ok(prompt.includes(`${recipeNumber(recipes[1])}. ${recipes[1].recipe}`));
  assert.ok(prompt.includes("순위:"));
});
