import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { findEasilyConfused, findUnclearDrugs } from "@/lib/voice/vocabulary";

test.describe("Voice assistant", () => {
  test("guests are asked to sign in", async ({ page }) => {
    await page.goto("/");
    await page.getByTestId("voice-start-button").click();
    await expect(
      page.getByText("Sign in to use the voice assistant.")
    ).toBeVisible();
    await expect(page.getByTestId("multimodal-input")).toBeVisible();
  });

  test("the spoken language choice is remembered", async ({ page }) => {
    await page.goto("/");
    const toggle = page.getByTestId("voice-language-button");
    await expect(toggle).toHaveText("EN");
    await toggle.click();
    await expect(toggle).toHaveText("नेपाली");
    await page.reload();
    await expect(toggle).toHaveText("नेपाली");
  });

  test("voice APIs refuse guests", async ({ page }) => {
    await page.goto("/");
    const statuses = await page.evaluate(() =>
      Promise.all(
        ["token", "tools", "transcript", "report"].map(async (path) => {
          const response = await fetch(`/api/voice/${path}`, {
            body: "{}",
            method: "POST",
          });
          return response.status;
        })
      )
    );
    expect(statuses).toEqual([403, 403, 403, 403]);
  });
});

test.describe("Voice drug name check", () => {
  test("exact drug names and ordinary words are accepted", () => {
    for (const query of [
      "Rifampicin dose for adults",
      "rifampin and fluoroquinolones",
      "treatment of pneumonia in pregnancy with renal impairment",
      "penicillins or amoxicillin/clavulanate",
    ]) {
      expect(findUnclearDrugs(query)).toEqual([]);
    }
  });

  test("near misses are reported, never corrected silently", () => {
    for (const [heard, drug] of [
      ["pretominid", "pretomanid"],
      ["clofazamine", "clofazimine"],
      ["delaminide", "delamanid"],
      ["subtriaxone", "ceftriaxone"],
      ["rifa pentine", "rifapentine"],
    ]) {
      const [unclear] = findUnclearDrugs(`dose of ${heard}`);
      expect(unclear.heard).toBe(heard);
      expect(unclear.possibleDrugs).toContain(drug);
    }
  });

  test("sound-alike drugs are flagged", () => {
    expect(findEasilyConfused("rifapentine dose")).toEqual([
      { drug: "rifapentine", soundsLike: ["rifampicin", "rifabutin"] },
    ]);
  });
});

test.describe("Voice near-speaker gate", () => {
  const RATE = 48_000;

  function runGate(input: Float32Array) {
    type Gate = {
      process: (inputs: Float32Array[][], outputs: Float32Array[][]) => boolean;
    };
    const registered: { create?: new () => Gate } = {};
    const scope = {
      AudioWorkletProcessor: Object,
      registerProcessor: (_name: string, create: new () => Gate) => {
        registered.create = create;
      },
      sampleRate: RATE,
    };
    const source = readFileSync("public/voice-gate-worklet.js", "utf8");
    new Function("globalThis", source)(scope);
    if (!registered.create) {
      throw new Error("The gate did not register.");
    }
    const gate = new registered.create();
    const output = new Float32Array(input.length);
    for (let i = 0; i + 128 <= input.length; i += 128) {
      gate.process(
        [[input.subarray(i, i + 128)]],
        [[output.subarray(i, i + 128)]]
      );
    }
    return output;
  }

  const level = (samples: Float32Array) =>
    Math.sqrt(samples.reduce((sum, x) => sum + x * x, 0) / samples.length);

  test("passes the doctor and silences a quieter voice", () => {
    // Two seconds each: doctor, background voice 16 dB lower, doctor.
    const input = new Float32Array(RATE * 6).map((_, i) => {
      const isDoctor = Math.floor(i / RATE / 2) !== 1;
      return (
        (isDoctor ? 0.2 : 0.2 * 0.158) *
        Math.sin((2 * Math.PI * 300 * i) / RATE)
      );
    });
    const output = runGate(input);
    const part = (from: number, to: number) =>
      level(output.subarray(from * RATE, to * RATE));

    expect(part(1, 2)).toBeCloseTo(0.2 / Math.SQRT2, 2);
    expect(part(3, 4)).toBeLessThan(0.001);
    expect(part(4.1, 6)).toBeCloseTo(0.2 / Math.SQRT2, 2);
  });
});
