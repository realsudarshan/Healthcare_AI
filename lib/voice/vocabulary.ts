/** Drugs a doctor may name, in the spelling the guidelines use. */
const DRUGS = [
  "amikacin",
  "amoxicillin",
  "ampicillin",
  "azithromycin",
  "bedaquiline",
  "benzylpenicillin",
  "capreomycin",
  "cefaclor",
  "cefadroxil",
  "cefalexin",
  "cefazolin",
  "cefepime",
  "cefixime",
  "cefoperazone",
  "cefotaxime",
  "cefpodoxime",
  "ceftazidime",
  "ceftriaxone",
  "cefuroxime",
  "ciprofloxacin",
  "clarithromycin",
  "clavulanate",
  "clindamycin",
  "clofazimine",
  "cloxacillin",
  "cotrimoxazole",
  "cycloserine",
  "delamanid",
  "dexamethasone",
  "dolutegravir",
  "doxycycline",
  "efavirenz",
  "erythromycin",
  "ethambutol",
  "ethionamide",
  "flucloxacillin",
  "gatifloxacin",
  "gentamicin",
  "imipenem",
  "isoniazid",
  "kanamycin",
  "levofloxacin",
  "linezolid",
  "meropenem",
  "metronidazole",
  "moxifloxacin",
  "norfloxacin",
  "ofloxacin",
  "oseltamivir",
  "penicillin",
  "piperacillin",
  "prednisolone",
  "prednisone",
  "pretomanid",
  "prothionamide",
  "pyrazinamide",
  "pyridoxine",
  "rifabutin",
  "rifampicin",
  "rifapentine",
  "streptomycin",
  "tazobactam",
  "terizidone",
  "vancomycin",
];

/** Correct spellings that must not be reported as a misheard drug. */
const OTHER_SPELLINGS = [
  "bacampicillin",
  "betamethasone",
  "carbenicillin",
  "cephalexin",
  "cephalosporin",
  "clavulanic",
  "cyclosporin",
  "cyclosporine",
  "fluoroquinolone",
  "isoniazide",
  "methicillin",
  "neomycin",
  "paromomycin",
  "pentamidine",
  "procainamide",
  "rifampin",
  "rifamycin",
  "trimoxazole",
];

const KNOWN_DRUGS = new Set([...DRUGS, ...OTHER_SPELLINGS]);

/** Names that sound alike but have different doses or uses. */
const EASILY_CONFUSED = [
  ["rifampicin", "rifapentine", "rifabutin"],
  ["levofloxacin", "moxifloxacin", "ciprofloxacin", "ofloxacin"],
  ["ethambutol", "ethionamide"],
  ["pretomanid", "delamanid"],
  ["prednisolone", "prednisone"],
  ["cefotaxime", "ceftriaxone", "ceftazidime", "cefuroxime"],
];

/**
 * Words Deepgram should expect, up to 500 tokens in total. The names are
 * common Nepali ones and are what makes most of them recognizable. Never add names from patient records: they would leave the app.
 */
export const ENGLISH_KEYTERMS = [
  "tuberculosis",
  "pneumonia",
  "GeneXpert",
  "MDR-TB",
  "XDR-TB",
  "line probe assay",
  "drug susceptibility testing",
  "fluoroquinolone",
  "sputum",
  "rifampicin",
  "rifapentine",
  "rifabutin",
  "isoniazid",
  "pyrazinamide",
  "ethambutol",
  "bedaquiline",
  "pretomanid",
  "delamanid",
  "linezolid",
  "clofazimine",
  "cycloserine",
  "levofloxacin",
  "moxifloxacin",
  "ethionamide",
  "amikacin",
  "streptomycin",
  "pyridoxine",
  "amoxicillin",
  "ceftriaxone",
  "azithromycin",
  "cotrimoxazole",
  "Nepali",
  ...["Acharya", "Adhikari", "Aryal", "Bajracharya", "Basnet", "Bhandari"],
  ...["Bhatta", "Bhattarai", "Bista", "Chaudhary", "Dahal", "Ghimire"],
  ...["Giri", "Gurung", "Karki", "KC", "Khadka", "Khanal", "Koirala"],
  ...["Lama", "Limbu", "Magar", "Maharjan", "Neupane", "Pandey", "Poudel"],
  ...["Rai", "Rana", "Regmi", "Sapkota", "Shakya", "Sharma", "Sherpa"],
  ...["Shrestha", "Subedi", "Tamang", "Thapa", "Yadav"],
  ...["Anil", "Bikash", "Bishnu", "Dipak", "Gita", "Hari", "Kamala"],
  ...["Krishna", "Laxmi", "Maya", "Nabin", "Prabin", "Prakash", "Ramesh"],
  ...["Rojina", "Sabina", "Sita", "Sunita", "Suresh"],
];

/** In Devanagari, because Latin keyterms corrupt Nova-3's Nepali output. */
export const NEPALI_KEYTERMS = [
  "क्षयरोग",
  "निमोनिया",
  "जीनएक्सपर्ट",
  "रिफाम्पिसिन",
  "रिफापेन्टिन",
  "आइसोनियाजिड",
  "पाइराजिनामाइड",
  "इथाम्बुटोल",
  "बेडाक्विलिन",
  "प्रेटोमानिड",
  "डेलामानिड",
  "लिनेजोलिड",
  "क्लोफाजिमिन",
  "साइक्लोसेरिन",
  "लेभोफ्लोक्सासिन",
  "मोक्सिफ्लोक्सासिन",
  "एमोक्सिसिलिन",
  "सेफ्ट्रियाक्सोन",
  "एजिथ्रोमाइसिन",
  "श्रेष्ठ",
  "अधिकारी",
  "गुरुङ",
  "तामाङ",
  "थापा",
  "महर्जन",
  "कोइराला",
  "घिमिरे",
  "चौधरी",
  "भण्डारी",
  "पौडेल",
  "कार्की",
  "सुनिता",
  "सीता",
  "लक्ष्मी",
  "विकास",
  "अंग्रेजी",
];

function editDistance(a: string, b: string) {
  let previous = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (let i = 1; i <= a.length; i += 1) {
    const current = [i];
    for (let j = 1; j <= b.length; j += 1) {
      current[j] = Math.min(
        previous[j] + 1,
        current[j - 1] + 1,
        previous[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)
      );
    }
    previous = current;
  }
  return previous[b.length];
}

function isKnownDrug(word: string) {
  return KNOWN_DRUGS.has(word) || KNOWN_DRUGS.has(word.replace(/s$/, ""));
}

function similarDrugs(word: string) {
  if (word.length < 7) {
    return [];
  }
  const limit = word.length >= 10 ? 3 : 2;
  return DRUGS.map((drug) => ({ distance: editDistance(word, drug), drug }))
    .filter(({ distance }) => distance <= limit)
    .sort((a, b) => a.distance - b.distance)
    .slice(0, 3)
    .map(({ drug }) => drug);
}

export type UnclearDrug = { heard: string; possibleDrugs: string[] };

/**
 * Finds words that are nearly, but not exactly, a drug name. The caller must
 * ask the doctor which was meant and never substitute a name itself.
 */
export function findUnclearDrugs(text: string): UnclearDrug[] {
  const words = text.toLowerCase().match(/\p{L}+/gu) ?? [];
  const unclear: UnclearDrug[] = [];

  for (const [index, word] of words.entries()) {
    if (isKnownDrug(word)) {
      continue;
    }
    const possibleDrugs = similarDrugs(word);
    if (possibleDrugs.length > 0) {
      unclear.push({ heard: word, possibleDrugs });
      continue;
    }
    // Speech-to-text may split one name in two, such as "rifa pentine".
    const next = words[index + 1];
    if (next && !isKnownDrug(next) && DRUGS.includes(word + next)) {
      unclear.push({
        heard: `${word} ${next}`,
        possibleDrugs: [word + next],
      });
    }
  }
  return unclear;
}

/** Sound-alikes of any drug named in the text, for the agent to check. */
export function findEasilyConfused(text: string) {
  const words = new Set(text.toLowerCase().match(/\p{L}+/gu) ?? []);
  return EASILY_CONFUSED.flatMap((group) =>
    group
      .filter((drug) => words.has(drug))
      .map((drug) => ({
        drug,
        soundsLike: group.filter((other) => !words.has(other)),
      }))
  ).filter(({ soundsLike }) => soundsLike.length > 0);
}
