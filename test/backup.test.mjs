import assert from "node:assert/strict";
import test from "node:test";
import { backupFrom, mergeBackup } from "../data.mjs";

test("v1 백업의 선택 항목을 복원하고 새 의도 결과도 보존한다", () => {
  const bean = { id: "bean-1", name: "테스트 원두", roastDate: "2024-02-23" };
  const brew = { id: "brew-1", beanId: bean.id, date: "2024-03-01", clicks: 24, temperature: 92, duration: "2:30" };
  const oldBackup = backupFrom({ version: 1, beans: [bean], brews: [brew] });
  const newBackup = backupFrom({ version: 1, beans: [bean], brews: [{ ...brew, outcome: "yes" }] });

  assert.equal(oldBackup.brews[0].day, 7);
  assert.equal(newBackup.brews[0].outcome, "yes");
  assert.deepEqual(mergeBackup(newBackup, oldBackup), newBackup);
  assert.throws(() => backupFrom({ version: 1, beans: [bean], brews: [{ ...brew, outcome: "invalid" }] }));
});
