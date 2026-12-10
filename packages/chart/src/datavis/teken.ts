// Copied from datavis 07aee57 src/lib/teken.ts. Change it there and copy again (packages/chart/README.md).
/**
 * Van een grafiek (type, tabel, kleuren) naar wat een component tekent. Elk type leest
 * zijn tabel op één vaste manier en gooit bij het bouwen als de tabel daar niet bij
 * past: een fout in de voorbeelddata breekt de build, niet de pagina.
 *
 * Wat past staat per type in `VORM`; `toets` geeft alles wat niet past als lijst meldingen
 * met een code (TODO 13), zodat een beheer bij het opslaan per rij kan melden in zijn eigen
 * taal. De lezers toetsen eerst en gooien de eerste melding als `TabelFout`.
 *
 * De vormen zijn die van tegenmacht-gasten (`site/src/lib/grafiek.ts` en
 * `site/src/components/grafiek/*.astro`), losgemaakt van kanten, optredens en zetels.
 * Componenten blijven dom: alle getallen en verhoudingen komen hier vandaan.
 */
import {
  getallen,
  isGetal,
  isLeeg,
  kleurplek,
  kleurVan,
  TabelFout,
  teksten,
  zinGeenGetal,
  zinGeenKleur,
  zinLeeg,
  type Balans,
  type Grafiek,
  type Kalender,
  type Kerncijfers,
  type Kleur,
  type Lijn,
  type Melding,
  type Ranglijst,
  type Staven,
  type Stippenveld,
  type Tafel,
  type TypeId,
  type Wafel,
} from './model.js';
import { asTop, deel, honderd, labelIndexen, som, weekdag } from './rekenen.js';

export interface Legendapost {
  naam: string;
  kleur: Kleur;
}

/** De legenda: de namen uit `kleuren` die in de grafiek voorkomen, in de volgorde van `kleuren`. */
export function legenda(g: Grafiek, aanwezig: Iterable<string>): Legendapost[] {
  const set = new Set(aanwezig);
  for (const n of set) kleurVan(g, n);
  return Object.entries(g.kleuren)
    .filter(([naam]) => set.has(naam))
    .map(([naam, kleur]) => ({ naam, kleur }));
}

/* ---------- de vaste vorm per type, en de toets ---------- */

type Soort = 'tekst' | 'getal' | 'datum';

interface Vorm {
  kolommen: readonly [min: number, max: number];
  rijen: readonly [min: number, max: number];
  /** Wat er per kolom in hoort; kolommen voorbij de lijst nemen de laatste soort. */
  soort: readonly Soort[];
  /**
   * Waar de namen staan die een kleurplek nodig hebben: een kolom met per rij een naam, of de
   * koppen van een reeks kolommen (van, tot en met). Kerncijfers hebben geen kleur.
   */
  kleur: { rij: number } | { koppen: readonly [van: number, tot: number] } | null;
}

/** Wat elk type aanneemt; de lezers hieronder lezen de tabel op precies deze manier. */
export const VORM: Record<TypeId, Vorm> = {
  kerncijfers: { kolommen: [2, 2], rijen: [2, 4], soort: ['tekst', 'getal'], kleur: null },
  staven: { kolommen: [2, 3], rijen: [1, Infinity], soort: ['tekst', 'getal'], kleur: { rij: 0 } },
  ranglijst: {
    kolommen: [3, 3],
    rijen: [1, Infinity],
    soort: ['tekst', 'tekst', 'getal'],
    kleur: { rij: 1 },
  },
  balans: {
    kolommen: [4, 5],
    rijen: [1, Infinity],
    soort: ['tekst', 'getal'],
    kleur: { koppen: [1, 3] },
  },
  lijn: {
    kolommen: [2, 5],
    rijen: [1, Infinity],
    soort: ['tekst', 'getal'],
    kleur: { koppen: [1, Infinity] },
  },
  wafel: { kolommen: [2, 2], rijen: [1, Infinity], soort: ['tekst', 'getal'], kleur: { rij: 0 } },
  stippenveld: {
    kolommen: [2, 2],
    rijen: [1, Infinity],
    soort: ['tekst', 'getal'],
    kleur: { rij: 0 },
  },
  kalender: {
    kolommen: [2, 2],
    rijen: [1, Infinity],
    soort: ['datum', 'tekst'],
    kleur: { rij: 1 },
  },
  tafel: { kolommen: [2, 2], rijen: [1, Infinity], soort: ['tekst', 'tekst'], kleur: { rij: 1 } },
};

const DATUM = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Alles wat niet past aan een grafiek, rij voor rij; een lege lijst is goed. Past het aantal
 * kolommen niet, dan alleen die melding: welke kolom wat is, staat dan niet vast. Een naam
 * zonder kleur komt één keer, bij de eerste rij of kolom waar hij staat.
 */
export function toets(g: Grafiek): Melding[] {
  const v = Object.hasOwn(VORM, g.type) ? VORM[g.type] : undefined;
  if (!v)
    return [
      {
        code: 'type',
        zin: `Grafiek "${g.titel}": onbekend type "${g.type}".`,
        waarde: String(g.type),
      },
    ];
  const t = g.tabel;
  const n = t.kolommen.length;
  const [kMin, kMax] = v.kolommen;
  if (n < kMin || n > kMax)
    return [
      {
        code: 'kolommen',
        zin: `Grafiek "${g.titel}" (${g.type}): ${n} kolommen, verwacht ${kMin === kMax ? kMin : `${kMin} tot ${kMax}`}.`,
        aantal: n,
        min: kMin,
        max: kMax,
      },
    ];

  const uit: Melding[] = [];
  const [rMin, rMax] = v.rijen;
  const rijen = t.rijen.length;
  if (rijen < rMin || rijen > rMax)
    uit.push({
      code: 'rijen',
      zin:
        g.type === 'kerncijfers'
          ? `Grafiek "${g.titel}": twee tot vier kerncijfers, niet ${rijen}.`
          : `Grafiek "${g.titel}" (${g.type}): een tabel zonder rijen.`,
      aantal: rijen,
      min: rMin,
      max: rMax,
    });

  if (g.type === 'ranglijst' && !(g.toon >= 1))
    uit.push({
      code: 'toon',
      zin: `Grafiek "${g.titel}": toon minstens één plek.`,
      waarde: g.toon,
    });

  const soort = (k: number) => v.soort[Math.min(k, v.soort.length - 1)]!;
  t.rijen.forEach((r, i) => {
    for (let k = 0; k < n; k++) {
      const c = r[k];
      if (soort(k) === 'getal') {
        if (!isGetal(c))
          uit.push({
            code: 'geen-getal',
            zin: zinGeenGetal(t, i, k),
            rij: i,
            kolom: k,
            ...(c === undefined ? {} : { waarde: c }),
          });
      } else if (isLeeg(c)) uit.push({ code: 'leeg', zin: zinLeeg(t, i, k), rij: i, kolom: k });
      else if (soort(k) === 'datum' && !DATUM.test(String(c)))
        uit.push({
          code: 'geen-datum',
          zin: `Grafiek "${g.titel}": "${c}" is geen datum als JJJJ-MM-DD.`,
          rij: i,
          kolom: k,
          waarde: c,
        });
    }
  });

  const zonderKleur = (naam: string, plek: { rij: number } | { kolom: number }) => {
    if (!kleurplek(g, naam))
      uit.push({ code: 'geen-kleur', zin: zinGeenKleur(g, naam), waarde: naam, ...plek });
  };
  if (v.kleur && 'rij' in v.kleur) {
    const k = v.kleur.rij;
    const gezien = new Set<string>();
    t.rijen.forEach((r, i) => {
      const c = r[k];
      if (isLeeg(c) || gezien.has(String(c))) return;
      gezien.add(String(c));
      zonderKleur(String(c), { rij: i });
    });
  } else if (v.kleur) {
    const [van, tot] = v.kleur.koppen;
    for (let k = van; k <= Math.min(tot, n - 1); k++) zonderKleur(t.kolommen[k]!, { kolom: k });
  }

  if (g.type === 'balans' && g.referentie && !t.rijen.some((r) => String(r[0]) === g.referentie))
    uit.push({
      code: 'referentie',
      zin: `Grafiek "${g.titel}": referentierij "${g.referentie}" staat niet in de tabel.`,
      waarde: g.referentie,
    });

  const a = g.type === 'lijn' ? g.aantekening : undefined;
  if (
    a &&
    (!t.kolommen.slice(1).includes(a.reeks) ||
      !t.rijen.some((r) => String(r[0]) === a.periode) ||
      !a.tekst.trim())
  )
    uit.push({
      code: 'aantekening',
      zin: `Grafiek "${g.titel}": de aantekening hoort bij een reeks en een periode uit de tabel, met tekst.`,
    });

  return uit;
}

/** Gooit de eerste melding als `TabelFout`; de lezers beginnen hiermee. */
function kijk(g: Grafiek): void {
  const [eerste] = toets(g);
  if (eerste) throw new TabelFout(eerste);
}

/* ---------- kerncijfers ---------- */

export function kerncijfers(g: Kerncijfers) {
  kijk(g);
  const wat = teksten(g.tabel, 0);
  const getal = getallen(g.tabel, 1);
  return wat.map((w, i) => ({ wat: w, getal: getal[i]! }));
}

/* ---------- staven ---------- */

export function staven(g: Staven) {
  kijk(g);
  const groepen = teksten(g.tabel, 0);
  const meting = getallen(g.tabel, 1);
  const referentie = g.tabel.kolommen.length === 3 ? getallen(g.tabel, 2) : null;
  const totaalM = som(meting);
  const totaalR = referentie ? som(referentie) : 0;
  const rijen = groepen.map((naam, i) => ({
    naam,
    kleur: kleurVan(g, naam),
    meting: deel(meting[i]!, totaalM),
    referentie: referentie ? deel(referentie[i]!, totaalR) : null,
  }));
  const max = Math.max(0.0001, ...rijen.flatMap((r) => [r.meting, r.referentie ?? 0]));
  return {
    metingNaam: g.tabel.kolommen[1]!,
    referentieNaam: referentie ? g.tabel.kolommen[2]! : null,
    rijen,
    /** breedte als deel van de beschikbare ruimte: de grootste staaf vult hem */
    breedte: (f: number) => f / max,
  };
}

/* ---------- ranglijst ---------- */

export function ranglijst(g: Ranglijst) {
  kijk(g);
  const namen = teksten(g.tabel, 0);
  const groepen = teksten(g.tabel, 1);
  const aantallen = getallen(g.tabel, 2);
  const alle = namen
    .map((naam, i) => ({
      naam,
      groep: groepen[i]!,
      kleur: kleurVan(g, groepen[i]!),
      aantal: aantallen[i]!,
    }))
    .sort((a, b) => b.aantal - a.aantal || a.naam.localeCompare(b.naam, 'nl'));
  const plekken = alle.slice(0, g.toon);
  const max = Math.max(1, ...plekken.map((p) => p.aantal));
  return {
    plekken,
    van: alle.length,
    legenda: legenda(
      g,
      plekken.map((p) => p.groep)
    ),
    breedte: (n: number) => n / max,
  };
}

/* ---------- balans ---------- */

export function balans(g: Balans) {
  kijk(g);
  const namen = teksten(g.tabel, 0);
  const [L, M, R] = [1, 2, 3].map((k) => getallen(g.tabel, k)) as [number[], number[], number[]];
  const rest = g.tabel.kolommen.length === 5 ? getallen(g.tabel, 4) : null;
  const [lNaam, mNaam, rNaam] = [1, 2, 3].map((k) => g.tabel.kolommen[k]!) as [
    string,
    string,
    string,
  ];
  const rijen = namen.map((naam, i) => {
    const noemer = L[i]! + M[i]! + R[i]!;
    return {
      naam,
      referentie: naam === g.referentie,
      links: deel(L[i]!, noemer),
      midden: deel(M[i]!, noemer),
      rechts: deel(R[i]!, noemer),
      noemer,
      rest: rest ? rest[i]! : 0,
    };
  });
  // De referentierij staat altijd onderaan, zoals de Kamer onder de programma's.
  rijen.sort((a, b) => Number(a.referentie) - Number(b.referentie));
  // De langste helft van alle rijen vult zijn kant.
  const schaal = Math.max(0.0001, ...rijen.map((r) => Math.max(r.links, r.rechts) + r.midden / 2));
  return {
    polen: {
      links: { naam: lNaam, kleur: kleurVan(g, lNaam) },
      midden: { naam: mNaam, kleur: kleurVan(g, mNaam) },
      rechts: { naam: rNaam, kleur: kleurVan(g, rNaam) },
    },
    restNaam: rest ? g.tabel.kolommen[4]! : null,
    rijen,
    breedte: (f: number) => f / schaal,
  };
}

/* ---------- lijn ---------- */

export function lijn(g: Lijn) {
  kijk(g);
  const perioden = teksten(g.tabel, 0);
  const namen = g.tabel.kolommen.slice(1);
  const kolomwaarden = namen.map((_, k) => getallen(g.tabel, k + 1));
  const totalen = perioden.map((_, i) => som(kolomwaarden.map((w) => w[i]!)));
  const waarde = (k: number, i: number) =>
    g.alsAandeel ? deel(kolomwaarden[k]![i]!, totalen[i]!) : kolomwaarden[k]![i]!;
  const n = perioden.length;
  const hoogste = Math.max(0, ...namen.flatMap((_, k) => perioden.map((_, i) => waarde(k, i))));
  const top = asTop(hoogste, g.alsAandeel);
  const x = (i: number) => (n === 1 ? 50 : (i / (n - 1)) * 100);
  const y = (v: number) => 100 - (v / top) * 100;
  const a = g.aantekening;
  const aantekening = a && {
    reeks: namen.indexOf(a.reeks),
    punt: perioden.indexOf(a.periode),
    tekst: a.tekst,
  };
  return {
    reeksen: namen.map((naam, k) => ({
      naam,
      kleur: kleurVan(g, naam),
      punten: perioden.map((p, i) => ({
        periode: p,
        waarde: waarde(k, i),
        x: x(i),
        y: y(waarde(k, i)),
      })),
    })),
    perioden: perioden.map((p, i) => ({ periode: p, x: x(i) })),
    labels: new Set(labelIndexen(n)),
    tikken: [0, top / 2, top].map((v) => ({ waarde: v, y: y(v) })),
    alsAandeel: !!g.alsAandeel,
    aantekening: aantekening ?? null,
  };
}

/* ---------- wafel ---------- */

export function wafel(g: Wafel) {
  kijk(g);
  const namen = teksten(g.tabel, 0);
  const aantallen = getallen(g.tabel, 1);
  const vakjes = honderd(aantallen);
  let n = 0;
  return {
    totaal: som(aantallen),
    groepen: namen.map((naam, i) => ({
      naam,
      kleur: kleurVan(g, naam),
      aantal: aantallen[i]!,
      vakjes: Array.from({ length: vakjes[i]! }, () => n++),
    })),
  };
}

/* ---------- stippenveld ---------- */

/**
 * Eén stip per eenheid. Bij veel eenheden kleinere stippen en meer per rij; er wordt
 * nooit iets afgekapt (Tegenmacht, `Stoelen.astro`).
 */
export function stippenveld(g: Stippenveld) {
  kijk(g);
  const namen = teksten(g.tabel, 0);
  const aantallen = getallen(g.tabel, 1);
  const totaal = som(aantallen);
  const veel = totaal > 1500;
  const stap = veel ? 6 : 10;
  const r = veel ? 2.2 : 3.8;
  const maxKolommen = veel ? 40 : 25;
  return {
    totaal,
    stap,
    r,
    groepen: namen.map((naam, i) => {
      const aantal = aantallen[i]!;
      const kol = Math.max(1, Math.min(maxKolommen, aantal));
      const rijen = Math.max(1, Math.ceil(aantal / kol));
      return {
        naam,
        kleur: kleurVan(g, naam),
        aantal,
        kolommen: kol,
        breedte: kol * stap,
        hoogte: rijen * stap,
      };
    }),
  };
}

/* ---------- kalender ---------- */

export function kalender(g: Kalender) {
  kijk(g);
  const datums = teksten(g.tabel, 0);
  const staten = teksten(g.tabel, 1);
  const maanden = new Map<
    string,
    {
      maand: string;
      dagen: { datum: string; staat: string; kleur: Kleur; rij: number; kolom: number }[];
    }
  >();
  datums.forEach((datum, i) => {
    const m = datum.slice(0, 7);
    const eerste = weekdag(`${m}-01`);
    const maand = maanden.get(m) ?? { maand: m, dagen: [] };
    maand.dagen.push({
      datum,
      staat: staten[i]!,
      kleur: kleurVan(g, staten[i]!),
      rij: weekdag(datum) + 1,
      kolom: Math.floor((Number(datum.slice(8, 10)) - 1 + eerste) / 7) + 1,
    });
    maanden.set(m, maand);
  });
  const lijst = [...maanden.values()]
    .sort((a, b) => a.maand.localeCompare(b.maand))
    .map((m) => ({ ...m, weken: Math.max(...m.dagen.map((d) => d.kolom)) }));
  return { maanden: lijst, legenda: legenda(g, staten) };
}

/* ---------- tafel ---------- */

export function tafel(g: Tafel) {
  kijk(g);
  const namen = teksten(g.tabel, 0);
  const groepen = teksten(g.tabel, 1);
  const stoelen = namen.map((naam, i) => ({
    naam,
    groep: groepen[i]!,
    kleur: kleurVan(g, groepen[i]!),
  }));
  const helft = Math.ceil(stoelen.length / 2);
  return {
    boven: stoelen.slice(0, helft),
    onder: stoelen.slice(helft),
    helft,
    legenda: legenda(g, groepen),
  };
}

/** Tekent elk type zonder fout? Voor de toets en de build: gooit bij de eerste fout. */
export function controleer(g: Grafiek): void {
  switch (g.type) {
    case 'kerncijfers':
      kerncijfers(g);
      break;
    case 'staven':
      staven(g);
      break;
    case 'ranglijst':
      ranglijst(g);
      break;
    case 'balans':
      balans(g);
      break;
    case 'lijn':
      lijn(g);
      break;
    case 'wafel':
      wafel(g);
      break;
    case 'stippenveld':
      stippenveld(g);
      break;
    case 'kalender':
      kalender(g);
      break;
    case 'tafel':
      tafel(g);
      break;
  }
}
