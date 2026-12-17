import { prisma } from "./prisma.js";

export const DEFAULT_SETTINGS = {
  /** Owner Privileges (points). Enforced on the server: off means no earning, no redeeming, hidden in the app. */
  privilegesEnabled: true,
  firstChapterDays: 100,
  supportPhone: "",
  supportWhatsapp: "",
  supportEmail: "",
  privacyPolicy: "",
  privacyPolicyAr: "",
  termsOfUse: "",
  termsOfUseAr: "",
};

export type Settings = typeof DEFAULT_SETTINGS;

export async function getSettings(): Promise<Settings> {
  const rows = await prisma.appSetting.findMany({ where: { key: { in: Object.keys(DEFAULT_SETTINGS) } } });
  const stored: Record<string, unknown> = {};
  for (const row of rows) stored[row.key] = JSON.parse(row.value);
  return { ...DEFAULT_SETTINGS, ...stored } as Settings;
}

export async function saveSettings(patch: Partial<Settings>): Promise<Settings> {
  for (const [key, value] of Object.entries(patch)) {
    if (value === undefined) continue;
    await prisma.appSetting.upsert({
      where: { key },
      update: { value: JSON.stringify(value) },
      create: { key, value: JSON.stringify(value) },
    });
  }
  return getSettings();
}
