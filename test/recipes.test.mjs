import assert from "node:assert/strict";
import test from "node:test";
import { makeBrew } from "../data.mjs";
import { aeroPress, filterRecipes, neo, recipes, serveOf } from "../recipes.mjs";

test("추천 레시피의 의도와 추출 설정을 v1 브루에 저장할 수 있다", () => {
  const beans = new Map([["sample", { id: "sample", roastDate: "2024-02-23" }]]);
  assert.equal(new Set(recipes.map((recipe) => recipe.recipe)).size, recipes.length);
  for (const preset of recipes) {
    const brew = makeBrew({ ...preset, id: "brew", beanId: "sample", date: "2024-03-01" }, beans);
    assert.equal(brew.recipe, preset.recipe);
    assert.equal(brew.intention, preset.intention);
    assert.equal(brew.brewer, preset.brewer);
    assert.equal(brew.coffee, preset.coffee);
    assert.equal(brew.water, preset.water);
    assert.equal(brew.temperature, preset.temperature ?? null);
    assert.equal(brew.duration, "");
    assert.equal(brew.clicks, null);
    assert.equal(brew.day, 7);
  }
});

test("추천 목록에 출처와 추출 순서가 있는 최소 25종이 드리퍼별로 들어 있다", () => {
  assert.ok(recipes.length >= 25);
  const counts = new Map();
  for (const recipe of recipes) {
    assert.ok(recipe.feature && recipe.intention && recipe.steps.length >= 2, recipe.recipe);
    assert.equal(new URL(recipe.source).protocol, "https:", recipe.recipe);
    assert.ok(recipe.coffee > 0 && recipe.water > 0, recipe.recipe);
    counts.set(recipe.brewer, (counts.get(recipe.brewer) ?? 0) + 1);
  }
  assert.deepEqual([...counts.keys()].sort(), ["하리오 V60", "하리오 스위치", "하리오 네오", "에어로프레스"].sort());
  assert.ok([...counts.values()].every((count) => count >= 2));
});

test("에어로프레스의 정방향과 역방향을 구분하고 다른 드리퍼 필터에는 영향을 주지 않는다", () => {
  const upright = filterRecipes(aeroPress, "upright");
  const inverted = filterRecipes(aeroPress, "inverted");
  assert.ok(upright.length >= 7 && inverted.length >= 6);
  assert.ok(upright.every((recipe) => recipe.orientation === "upright"));
  assert.ok(inverted.every((recipe) => recipe.orientation === "inverted"));
  assert.equal(filterRecipes(aeroPress).length, upright.length + inverted.length);
  assert.deepEqual(filterRecipes("하리오 V60", "inverted"), filterRecipes("하리오 V60"));
  assert.equal(filterRecipes("", "inverted").length, recipes.length);
});

test("모든 드리퍼를 핫과 아이스로 나누고 아이스는 얼음량과 함께 2종 이상 있다", () => {
  for (const brewer of ["하리오 V60", "하리오 스위치", "하리오 네오", aeroPress]) {
    const hot = filterRecipes(brewer, "", "hot");
    const iced = filterRecipes(brewer, "", "iced");
    assert.equal(hot.length + iced.length, filterRecipes(brewer).length, brewer);
    assert.ok(hot.length >= 2 && iced.length >= 2, brewer);
    assert.ok(iced.every((recipe) => (recipe.ice > 0 || recipe.iced) && serveOf(recipe) === "iced"), brewer);
  }
  assert.equal(filterRecipes("", "", "hot").length + filterRecipes("", "", "iced").length, recipes.length);
  assert.ok(filterRecipes("", "", "iced").every((recipe) => recipe.ice > 0 || recipe.iced === true));
  for (const orientation of ["upright", "inverted"]) {
    const iced = filterRecipes(aeroPress, orientation, "iced");
    assert.ok(iced.length >= 1 && iced.every((recipe) => recipe.orientation === orientation), orientation);
  }
});

test("모든 레시피에 근거가 있는 C40 클릭 범위가 있다", () => {
  for (const recipe of recipes) {
    const [min, max] = recipe.c40 ?? [];
    assert.ok(Number.isInteger(min) && Number.isInteger(max) && min <= max && max - min <= 4, recipe.recipe);
    assert.ok(min >= 5 && max <= 45, recipe.recipe);
    assert.ok(["c40", "grinder", "descriptor", "estimate"].includes(recipe.grind?.basis), recipe.recipe);
  }
});

test("네오는 일반과 스위치 베이스 조합으로 나뉜다", () => {
  const plain = filterRecipes(neo, "plain");
  const switchBase = filterRecipes(neo, "switch");
  assert.ok(plain.length >= 1 && switchBase.length >= 1);
  assert.ok(switchBase.every((recipe) => recipe.base === "switch"));
  assert.ok(plain.every((recipe) => !recipe.base));
  assert.equal(plain.length + switchBase.length, filterRecipes(neo).length);
  assert.ok(recipes.every((recipe) => !recipe.base || recipe.brewer === neo));
});
