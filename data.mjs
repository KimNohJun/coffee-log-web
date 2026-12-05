import { roastDay } from "./dates.mjs";

const emptyJournal = { version: 1, beans: [], brews: [] };
const beanText = { name: 120, roaster: 120, origin: 120, tastingNotes: 160, shop: 120 };
const brewText = { recipe: 120, intention: 160, taste: 500, next: 500 };
const brewNumbers = {
  coffee: [0.1, 1000, 10],
  water: [0.1, 10000, 10],
  clicks: [0, 300, 1],
  temperature: [0, 100, 10],
  rating: [1, 5, 1],
};
export const outcomes = { yes: "예", unsure: "애매", no: "아니오" };
export const brewers = ["하리오 V60", "하리오 스위치", "하리오 네오", "에어로프레스", "기타"];

function invalidBackup() {
  return new Error("커피 기록 v0.1에서 내보낸 JSON 파일인지 확인해 주세요.");
}

function textFields(record, fields) {
  const values = {};
  for (const [key, limit] of Object.entries(fields)) {
    const value = record[key] ?? "";
    if (typeof value !== "string" || value.length > limit) throw invalidBackup();
    values[key] = value.trim();
  }
  return values;
}

export function makeBean(record) {
  if (!record || typeof record.id !== "string" || !record.id || record.id.length > 100 ||
      roastDay(record.roastDate, record.roastDate) !== 0) throw invalidBackup();

  const fields = textFields(record, beanText);
  if (!fields.name) throw new Error("원두 이름을 입력해 주세요.");
  return { id: record.id, roastDate: record.roastDate, ...fields, ...beanProfile(record) };
}

export const roastLevels = { light: "라이트", medium: "미디엄", dark: "다크" };
export const gaugeLabels = { acidity: "산미", body: "바디감", ferment: "발효도" };

// 레시피 추천용 맛 프로필. 비어 있는 값은 저장하지 않아 이전 백업과 모양이 같다.
function beanProfile(record) {
  const profile = {};
  if (record.roastLevel) {
    if (!(record.roastLevel in roastLevels)) throw invalidBackup();
    profile.roastLevel = record.roastLevel;
  }
  if (record.weight !== undefined && record.weight !== null && record.weight !== "") {
    const weight = Number(record.weight);
    if (!Number.isFinite(weight) || weight <= 0 || weight > 5000) throw invalidBackup();
    profile.weight = weight;
  }
  for (const key of Object.keys(gaugeLabels)) {
    if (record[key] === undefined || record[key] === null || record[key] === "") continue;
    const value = Number(record[key]);
    if (!Number.isInteger(value) || value < 1 || value > 5) throw invalidBackup();
    profile[key] = value;
  }
  return profile;
}

export function makeBrew(record, beans) {
  if (!record || typeof record.id !== "string" || !record.id || record.id.length > 100) {
    throw invalidBackup();
  }

  const bean = beans.get(record.beanId);
  if (!bean) throw new Error("브루에 연결된 원두를 찾을 수 없어요.");

  const day = roastDay(bean.roastDate, record.date);
  if (day === null) throw new Error("추출일은 로스팅일과 같거나 이후여야 해요.");

  const fields = textFields(record, brewText);
  const brewer = record.brewer ?? "";
  const duration = record.duration ?? "";
  if ((brewer !== "" && !brewers.includes(brewer)) ||
      (duration !== "" && (typeof duration !== "string" || !/^\d{1,3}:[0-5]\d$/.test(duration)))) {
    throw new Error("추출 도구와 총 시간(분:초)을 확인해 주세요.");
  }

  for (const [key, [min, max, precision]] of Object.entries(brewNumbers)) {
    const value = record[key] ?? null;
    if (value !== null && (!Number.isFinite(value) || value < min || value > max ||
        !Number.isInteger(value * precision))) throw invalidBackup();
    fields[key] = value;
  }
  const outcome = record.outcome ?? "";
  if (typeof outcome !== "string" || (outcome !== "" && !Object.hasOwn(outcomes, outcome))) throw invalidBackup();
  const brew = { id: record.id, beanId: bean.id, date: record.date, day, brewer, duration, ...fields };
  if (outcome) brew.outcome = outcome;
  return brew;
}

export function backupFrom(raw) {
  if (raw?.version !== 1 || !Array.isArray(raw.beans) || !Array.isArray(raw.brews)) {
    throw invalidBackup();
  }
  const beans = raw.beans.map(makeBean);
  const byId = new Map(beans.map((bean) => [bean.id, bean]));
  const brews = raw.brews.map((brew) => makeBrew(brew, byId));
  if (byId.size !== beans.length || new Set(brews.map((brew) => brew.id)).size !== brews.length) {
    throw invalidBackup();
  }
  return { version: 1, beans, brews };
}

function mergeRecords(existing, incoming) {
  const records = new Map(existing.map((record) => [record.id, record]));
  for (const record of incoming) {
    const current = records.get(record.id);
    if (current) {
      const { outcome, ...entry } = record;
      const { outcome: savedOutcome, ...savedEntry } = current;
      if (JSON.stringify(entry) !== JSON.stringify(savedEntry) ||
          (savedOutcome && outcome && savedOutcome !== outcome)) {
        throw new Error("같은 기록 ID에 다른 내용이 있어요. 백업 파일을 확인해 주세요.");
      }
      if (savedOutcome && !outcome) continue;
    }
    records.set(record.id, record);
  }
  return [...records.values()];
}

export function mergeBackup(current, backup) {
  return {
    version: 1,
    beans: mergeRecords(current.beans, backup.beans),
    brews: mergeRecords(current.brews, backup.brews),
  };
}

let database;

function openDatabase() {
  if (!database) {
    database = new Promise((resolve, reject) => {
      const request = indexedDB.open("coffee-log-web", 1);
      request.onupgradeneeded = () => request.result.createObjectStore("journal");
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    }).catch((error) => {
      database = undefined;
      throw error;
    });
  }
  return database;
}

export async function accessJournal(update) {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    // Read and write within one transaction so two tabs cannot overwrite each other's records.
    const transaction = db.transaction("journal", update ? "readwrite" : "readonly");
    const store = transaction.objectStore("journal");
    const request = store.get("data");
    let result;
    let validationError;

    request.onsuccess = () => {
      result = request.result ?? emptyJournal;
      if (!update) return;
      try {
        result = update(result);
        store.put(result, "data");
      } catch (error) {
        validationError = error;
        transaction.abort();
      }
    };
    transaction.oncomplete = () => resolve(result);
    transaction.onabort = () => reject(validationError ?? transaction.error);
  });
}

export function newId() {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}
