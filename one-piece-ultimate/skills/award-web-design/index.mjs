/**
 * Award-level web design intelligence.
 * Generates a context-sensitive art direction; it is a design brief, not a fixed template.
 */
const DIRECTIONS = [
  { id: "editorial-luxe", name: "Editorial Luxury", bestFor: ["fashion", "beauty", "jewelry", "architecture", "hotel", "luxury", "interior"],
    palette: "warm paper, ink, one restrained metallic or mineral accent", type: "expressive editorial serif paired with a precise sans", composition: "asymmetric editorial grid, oversized type, generous negative space", motion: "quiet image reveals and deliberate scroll transitions", "3d": "only for a tactile product or spatial story" },
  { id: "neo-brutalist", name: "Neo-Brutalist Culture", bestFor: ["music", "artist", "creative", "agency", "streetwear", "event", "festival"],
    palette: "high-contrast neutral base with one loud project-specific accent", type: "heavy display typography with utilitarian supporting text", composition: "hard edges, bold scale shifts, deliberate grid breaks", motion: "snappy transitions, kinetic type used sparingly", "3d": "bold dimensional object only if it reinforces the concept" },
  { id: "swiss-precision", name: "Swiss Precision", bestFor: ["saas", "finance", "consulting", "technology", "software", "dashboard", "b2b"],
    palette: "quiet neutral foundation with a single functional accent", type: "high-legibility grotesk with disciplined type scale", composition: "strict grid, clear hierarchy, dense but calm information design", motion: "functional feedback, restrained state transitions", "3d": "usually unnecessary; use data visualization instead" },
  { id: "immersive-spatial", name: "Immersive Spatial", bestFor: ["3d", "game", "automotive", "product launch", "architecture", "metaverse", "experience"],
    palette: "deep or atmospheric base chosen to support the subject, not default black", type: "confident display face with minimal interface typography", composition: "cinematic focal point, layered depth, controlled negative space", motion: "camera or object movement tied to user intent, not constant spectacle", "3d": "Three.js/WebGL/R3F when it adds spatial understanding; provide static fallback" },
  { id: "organic-minimal", name: "Organic Minimalism", bestFor: ["wellness", "food", "sustainability", "community", "education", "health"],
    palette: "natural muted tones sampled conceptually from the subject; never assume green", type: "humanist sans or warm serif with readable body copy", composition: "soft geometry, generous rhythm, photography-led sections", motion: "gentle transitions and subtle depth", "3d": "only lightweight illustrative depth when it clarifies a story" },
  { id: "neo-modernist", name: "Neo-Modernist Product", bestFor: ["startup", "app", "mobile", "product", "platform", "marketplace"],
    palette: "one distinctive brand hue with balanced neutrals; derive from brand context", type: "contemporary sans with a memorable display treatment", composition: "modular but non-repetitive sections, product UI as the hero", motion: "micro-interactions with clear feedback", "3d": "optional product visualization, never decorative blobs" },
  { id: "archive-gallery", name: "Archive / Gallery", bestFor: ["portfolio", "photography", "museum", "gallery", "artist", "architecture"],
    palette: "gallery-neutral palette that lets the work lead", type: "typographic contrast with catalog-like captions", composition: "image-first layouts, varied editorial ratios, curated whitespace", motion: "minimal; preserve image focus", "3d": "only for navigable collections or spatial exhibitions" },
  { id: "kinetic-editorial", name: "Kinetic Editorial", bestFor: ["media", "magazine", "news", "sports", "campaign", "storytelling"],
    palette: "highly legible base plus a story-specific signal color", type: "oversized variable/display typography with strong reading rhythm", composition: "layered editorial panels, changing section tempo, strong art direction", motion: "scroll-linked motion only when it supports narrative", "3d": "rare; prioritize performance and content" },
];

const REFERENCES = [
  { name: "Awwwards", url: "https://www.awwwards.com/", use: "award-winning digital experiences; study interaction, craft and overall concept" },
  { name: "Godly", url: "https://godly.website/", use: "curated contemporary web design; inspect layouts and art direction" },
  { name: "SiteInspire", url: "https://www.siteinspire.com/", use: "searchable website references by style, type and industry" },
  { name: "Lapa Ninja", url: "https://www.lapa.ninja/", use: "landing page patterns, section sequencing and conversion structure" },
  { name: "Minimal Gallery", url: "https://minimal.gallery/", use: "minimal interfaces, typography and restraint" },
  { name: "Codrops", url: "https://tympanus.net/codrops/", use: "experimental CSS, motion and interaction implementation techniques" },
  { name: "Three.js Examples", url: "https://threejs.org/examples/", use: "real-time 3D implementation patterns and performance-aware examples" },
  { name: "React Three Fiber", url: "https://r3f.docs.pmnd.rs/", use: "React-based 3D scene architecture and implementation guidance" },
];

function score(direction, text) {
  const matches = direction.bestFor.filter((word) => text.includes(word)).length;
  return matches * 3;
}
function hash(text) {
  let h = 2166136261;
  for (const c of text) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

export function run(input = {}) {
  const request = String(input.request || input.prompt || "Build a distinctive website").trim();
  const text = `${request} ${input.brand || ""} ${input.audience || ""}`.toLowerCase();
  const recent = new Set((input.recent_directions || []).map((x) => String(x).toLowerCase()));
  const pool = DIRECTIONS.filter((d) => !recent.has(d.id) && !recent.has(d.name.toLowerCase()));
  const available = pool.length ? pool : DIRECTIONS;
  const ranked = available.map((d) => ({ d, score: score(d, text) }))
    .sort((a, b) => b.score - a.score || a.d.id.localeCompare(b.d.id));
  const topScore = ranked[0].score;
  const tied = ranked.filter((x) => x.score === topScore);
  const chosen = tied[hash(text) % tied.length].d;
  const alternatives = ranked.filter((x) => x.d.id !== chosen.id).slice(0, 2).map((x) => ({ id: x.d.id, name: x.d.name, rationale: `Alternative direction if the project needs a different emotional tone.` }));
  const needs3d = /\b(3d|three\.js|webgl|r3f|immersive|spatial|product configurator|virtual tour)\b/i.test(request);
  return {
    direction: {
      id: chosen.id, name: chosen.name, palette: chosen.palette, typography: chosen.type,
      composition: chosen.composition, motion: chosen.motion,
      "3d_strategy": needs3d ? chosen["3d"] : "Do not add 3D by default. Use it only if the content benefits from spatial interaction; otherwise use strong imagery and typography.",
      rationale: `Selected from project language and context: ${chosen.bestFor.join(", ")}. Treat this as a starting art direction, not a rigid template.`,
    },
    alternatives,
    anti_patterns: [
      "Do not default to emerald/green gradients, purple-blue gradients, glowing blobs or generic AI dashboard styling.",
      "Do not repeat the same centered hero + three equal cards + logo strip + FAQ sequence unless the content genuinely calls for it.",
      "Do not choose Inter, glass cards, pill buttons, rounded cards or a dark theme automatically; justify each choice.",
      "Do not use glassmorphism as a surface decoration everywhere. Reserve it for meaningful layered surfaces with readable contrast.",
      "Do not add fake metrics, fake testimonials, invented client logos or filler copy.",
      "Do not copy a reference site. Extract principles and create an original composition for this brand and content.",
    ],
    reference_research: REFERENCES,
    quality_gates: [
      "Write a one-sentence creative concept and explain why the art direction fits this audience.",
      "Create a token system for color, typography, spacing, radius, shadows, borders and motion before styling components.",
      "Design at least three visually distinct section compositions; avoid repeating identical card grids.",
      "Check 360-390px mobile, tablet and 1440px+ desktop; no overflow or broken hierarchy.",
      "Use semantic HTML, keyboard-visible focus, accessible contrast, reduced-motion support and descriptive labels.",
      "If using 3D, provide loading state, interaction fallback, reduced-motion behavior and a non-WebGL fallback.",
      "Capture screenshots and inspect the actual rendered result; fix spacing, typography, alignment and responsive defects.",
      "Performance: lazy-load below-fold media, compress images, avoid oversized textures and keep animation purposeful.",
    ],
  };
}
