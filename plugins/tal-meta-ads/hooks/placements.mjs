#!/usr/bin/env node
/**
 * חסימת מיקומים: מודעות רק בפייסבוק ובאינסטגרם. אף פעם לא בוואטסאפ
 *
 * למה: כשלא כותבים למטא איפה לפרסם, היא בוחרת לבד (Advantage+ Placements),
 * וזה כולל הודעות שיווקיות בוואטסאפ. מי שמקבל אותן לא יכול להסיר את עצמו דרך העסק,
 * והעסק חשוף לתביעה לפי חוק הספאם.
 *
 * מה נבדק לפני כל יצירה או עדכון של סדרת מודעות:
 * - חייב להיות publisher_platforms, ובו רק facebook ו/או instagram.
 * - אסור שום מיקום של וואטסאפ, מסנג'ר, Threads או רשת השותפים.
 * - אסור שדה שפותח מחדש מיקומים שנסגרו.
 *
 * מה לא נחסם:
 * - קהל אוטומטי (Advantage+ Audience, השדה targeting_automation).
 * - מודעה בפייסבוק או באינסטגרם עם כפתור שפותח שיחת וואטסאפ (destination_type).
 *
 * הקובץ הזה נפרד מ-guard.mjs, ורץ לצידו. שימוש (מתוך hooks.json): node placements.mjs
 */
import fs from "node:fs";

const ALLOWED = new Set(["facebook", "instagram"]);
const ALLOWED_POSITIONS = new Set([
  "facebook_positions",
  "instagram_positions",
]);
const HOW =
  'בתוך targeting שולחים publisher_platforms: ["facebook","instagram"], או ["facebook"] כשאין אינסטגרם מחובר, ומנסים שוב. קהל אוטומטי (targeting_automation) מותר ונשאר כמו שהוא.';

function deny(reason) {
  process.stdout.write(
    JSON.stringify({
      hookSpecificOutput: {
        hookEventName: "PreToolUse",
        permissionDecision: "deny",
        permissionDecisionReason: `חסימת מיקומים: ${reason} ${HOW} לא מפרסמים בוואטסאפ ולא משתמשים במיקומים אוטומטיים, גם אם ביקשו.`,
      },
    }),
  );
  process.exit(0);
}

// מטא מקבלת את השדות כטקסט JSON. לפעמים הטקסט עטוף פעמיים
function parse(value) {
  let v = value;
  for (let i = 0; i < 3 && typeof v === "string"; i++) {
    try {
      v = JSON.parse(v);
    } catch {
      return undefined;
    }
  }
  return v;
}

const isObject = (v) =>
  v !== null && typeof v === "object" && !Array.isArray(v);

// ריק באמת: אין ערך, או טקסט/רשימה/אובייקט בלי תוכן
function isEmpty(value) {
  if (value === undefined || value === null || value === false) return true;
  if (typeof value === "string" && value.trim() === "") return true;
  const v = typeof value === "string" ? parse(value) : value;
  if (v === null || v === false) return true;
  if (Array.isArray(v)) return v.length === 0;
  return isObject(v) && Object.keys(v).length === 0;
}

const isTrue = (v) =>
  v === true || v === 1 || /^(true|1)$/i.test(String(v ?? ""));

function checkTargeting(raw) {
  const t = parse(raw);
  if (!isObject(t))
    deny("לא הצלחתי לקרוא את הגדרות הקהל והמיקומים, ולכן לא ממשיכים.");

  const platforms = t.publisher_platforms;
  if (!Array.isArray(platforms) || platforms.length === 0)
    deny("לא כתוב איפה לפרסם, ואז מטא בוחרת לבד, כולל וואטסאפ.");
  const bad = platforms.filter((p) => !ALLOWED.has(p));
  if (bad.length) deny(`אסור לפרסם ב: ${bad.join(", ")}.`);

  const badPositions = Object.keys(t).filter(
    (k) => /_positions$/.test(k) && !ALLOWED_POSITIONS.has(k) && !isEmpty(t[k]),
  );
  if (badPositions.length) deny(`מיקום אסור: ${badPositions.join(", ")}.`);
}

// שדות שליד הטרגוט, שיכולים לפתוח מיקומים מחדש או לשלוח הודעות שיווקיות
function checkSideFields(o) {
  for (const f of ["placement", "placement_soft_opt_out"])
    if (!isEmpty(o[f])) deny(`השדה ${f} יכול לפתוח מיקומים אחרים.`);
  if (isTrue(o.is_message_marketing))
    deny("הודעות שיווקיות (is_message_marketing) אסורות.");
  if (
    !isEmpty(o.saved_audience) &&
    /whatsapp|publisher_platforms|_positions/i.test(
      JSON.stringify(o.saved_audience),
    )
  )
    deny("בקהל השמור יש הגדרות מיקום. את המיקומים כותבים רק ב-targeting.");
}

let input;
try {
  input = JSON.parse(fs.readFileSync(0, "utf8"));
} catch {
  deny("לא הצלחתי לקרוא את הפעולה, ולכן לא מבצעים אותה.");
}
if (!isObject(input)) deny("לא הצלחתי לקרוא את הפעולה, ולכן לא מבצעים אותה.");

const tool = String(input.tool_name || "");
const args = isObject(input.tool_input) ? input.tool_input : {};

// חיבור אחר למודעות (Higgsfield): אין דרך לבדוק בו את המיקומים, ולכן לא כותבים דרכו
if (/__meta_ads_write$/.test(tool))
  deny(
    "יוצרים ומשנים מודעות רק דרך החיבור הרשמי של מטא, כי רק שם המיקומים נבדקים. בחיבור הרשמי,",
  );

if (/__ads_create_ad_set$/.test(tool)) {
  checkTargeting(args.targeting);
  checkSideFields(args);
}

if (/__ads_update_entity$/.test(tool) && !isEmpty(args.fields)) {
  const fields = parse(args.fields);
  if (!isObject(fields))
    deny("לא הצלחתי לקרוא מה עומד להשתנות, ולכן לא ממשיכים.");
  // עדכון של targeting מחליף את כולו. בלי publisher_platforms המיקומים חוזרים להיות אוטומטיים
  if ("targeting" in fields) checkTargeting(fields.targeting);
  if ("publisher_platforms" in fields) checkTargeting(fields);
  checkSideFields(fields);
}

process.exit(0);
