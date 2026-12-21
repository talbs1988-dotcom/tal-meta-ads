#!/usr/bin/env node
/**
 * יצירת קריאייטיבים למודעות — OpenAI Images API
 *
 * שימוש:
 *   node generate-images.mjs <prompts.json> <output-dir>
 *   node generate-images.mjs --check      ← רק בודק אם המפתח קיים, בלי להציג אותו
 *
 * prompts.json — מערך: [{ "id": "v1-hero", "prompt": "..." }, ...]
 * כל תמונה נשמרת כ-<id>.png בתיקיית הפלט.
 *
 * המפתח נקרא מ-OPENAI_API_KEY בסביבה, או מקובץ .env בתיקייה הנוכחית
 * או בתיקיות שמעליה, עד התיקייה הראשית של מוח העסק.
 */

import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import { resolve, join, dirname } from "node:path";
import { homedir } from "node:os";

// ── הגדרות ──────────────────────────────────────────────
const QUALITY = "low"; // ~0.006$ לתמונה. ההבדל מ-high לא נראה בפיד.
const MODEL = "gpt-image-2";
const SIZE = process.env.AD_SIZE || "1024x1024"; // ריבוע = פורמט פיד סטנדרטי
// ────────────────────────────────────────────────────────

// קורא רק את השורה של המפתח. מטפל גם ב-export, במרכאות ובקבצים מווינדוס
function keyFromFile(envPath) {
  if (!existsSync(envPath)) return "";
  const line = readFileSync(envPath, "utf8")
    .replace(/^\uFEFF/, "")
    .split(/\r?\n/)
    .find((l) => /^\s*(export\s+)?OPENAI_API_KEY\s*=/.test(l));
  if (!line) return "";
  return line
    .slice(line.indexOf("=") + 1)
    .trim()
    .replace(/^(["'])(.*)\1$/, "$2")
    .trim();
}

// מוח העסק: התיקייה הראשית, שהשורה הראשונה ב-CLAUDE.md שלה היא הסימן הזה
function isBrain(dir) {
  const file = join(dir, "CLAUDE.md");
  return (
    existsSync(file) &&
    readFileSync(file, "utf8").slice(0, 200).includes("tal-office:business")
  );
}

// מחפש .env בתיקייה הנוכחית ובתיקיות שמעליה, ועוצר במוח העסק או לפני תיקיית הבית
function findApiKey() {
  const fromShell = (process.env.OPENAI_API_KEY || "").trim();
  if (fromShell) return fromShell;

  const start = resolve(".");
  for (let dir = start; ; dir = dirname(dir)) {
    if (dir !== start && dir === homedir()) return "";
    const key = keyFromFile(join(dir, ".env"));
    if (key) return key;
    if (isBrain(dir) || dirname(dir) === dir) return "";
  }
}

function loadApiKey() {
  const key = findApiKey();
  if (key) return key;

  console.error("❌ לא נמצא מפתח.");
  console.error("   הוסיפו OPENAI_API_KEY לקובץ .env בתיקייה הראשית של העסק,");
  console.error("   או הגדירו אותו כמשתנה סביבה.");
  process.exit(1);
}

function checkPrompt(item) {
  const p = (item.prompt || "").toLowerCase();
  if (!p.includes("no text") && !p.includes("no letters")) {
    console.warn(
      `   ⚠️  "${item.id}" — חסר "no text" בפרומפט. עברית תצא שבורה.`,
    );
  }
}

async function generateOne(apiKey, item, outDir) {
  const res = await fetch("https://api.openai.com/v1/images/generations", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: MODEL,
      prompt: item.prompt,
      size: SIZE,
      quality: QUALITY,
      n: 1,
    }),
  });

  if (!res.ok) {
    const body = await res.text();
    throw new Error(`${res.status} — ${body.slice(0, 300)}`);
  }

  const data = await res.json();
  const b64 = data?.data?.[0]?.b64_json;
  if (!b64) throw new Error("התשובה חזרה בלי תמונה");

  const outPath = join(outDir, `${item.id}.png`);
  writeFileSync(outPath, Buffer.from(b64, "base64"));
  return outPath;
}

async function main() {
  const [promptsFile, outDirArg] = process.argv.slice(2);

  // בדיקה בלבד: אומר אם המפתח קיים, בלי להציג אותו ובלי לפנות ל-OpenAI
  if (promptsFile === "--check") {
    const found = Boolean(findApiKey());
    console.log(found ? "✅ OPENAI_API_KEY קיים" : "❌ OPENAI_API_KEY חסר");
    process.exit(found ? 0 : 1);
  }

  if (!promptsFile) {
    console.error(
      "שימוש: node generate-images.mjs <prompts.json> <output-dir>",
    );
    process.exit(1);
  }

  const outDir = resolve(outDirArg || "./out");
  if (!existsSync(outDir)) mkdirSync(outDir, { recursive: true });

  const items = JSON.parse(readFileSync(resolve(promptsFile), "utf8"));
  const apiKey = loadApiKey();

  console.log(`\n🎨 ${items.length} קריאייטיבים · ${SIZE} · איכות ${QUALITY}`);
  console.log(`   עלות משוערת: ~$${(items.length * 0.006).toFixed(3)}\n`);

  items.forEach(checkPrompt);

  let ok = 0;
  for (const item of items) {
    process.stdout.write(`   ${item.id} ... `);
    try {
      await generateOne(apiKey, item, outDir);
      console.log("✓");
      ok++;
    } catch (err) {
      console.log(`✗  ${err.message}`);
    }
  }

  console.log(`\n✅ ${ok}/${items.length} נוצרו → ${outDir}`);
  if (ok > 0) {
    console.log("   הצעד הבא: להלביש טקסט עם templates/overlay.html\n");
  }
}

main().catch((e) => {
  console.error("\n❌", e.message);
  process.exit(1);
});
