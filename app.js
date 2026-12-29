// Entry of the Coeval Atlas UI. Fifth step: the person view of one life. The face of the person moves along the track
// (animation.js), every trip the same length on screen; the people met appear above the place of each encounter, with
// a pulse, while both are there. A time bar plays, pauses, jumps from meeting to meeting and can be dragged with the
// mouse. A click on a face met opens the card of the encounter; the search opens another person, and the levels of the
// encounters (documented, or documented + plausible) are chosen in the time bar. No trail yet.

// Imported as MapLibreMap: a plain "Map" would hide the JavaScript Map collection in this module.
import { Map as MapLibreMap, Marker } from "./vendor/maplibre-gl-6.16.0/maplibre-gl.mjs";
import {
  endYearOf, leaveAt, legPlacesAt, meetingMoment, meetingVisible, meetings, positionAt, schedule, tripPointsAt,
  tripYearsAt, yearOf,
} from "./animation.js";

// Version of the site (semver). Changed only by scripts/bump-version.sh, never by hand.
const UI_VERSION = "0.24.0";

// Base map: OpenFreeMap, no key and no cookies, all styles on the same host (one CSP entry). Positron is light grey;
// liberty and bright are the coloured OSM look; dark and fiord (blue) are darker, served but not on the quick start
// page and not yet reworked by OpenFreeMap. The page takes ?style=<name> (only names of this list); the light / dark
// switch of the title writes it. The dark map is fiord (2026-12-05): dark was black on black on a phone in daylight.
// Default by layout: bright on a phone (MOBILE_LAYOUT), fiord on a wider screen, where it goes with the dark panels.
const BASE_STYLE_ROOT = "https://tiles.openfreemap.org/styles/";
const BASE_STYLES = ["positron", "liberty", "bright", "dark", "fiord"];
const DARK_BASE_STYLE = "fiord";
const LIGHT_BASE_STYLE = "bright";
// The mobile layout, the same width as the @media of style.css: there the card is a sheet at the bottom of the map,
// right above the time bar, so when it is open it covers the bottom too. Up here: the default map depends on it.
const MOBILE_LAYOUT = window.matchMedia("(max-width: 767px), (max-height: 500px)");
const DEFAULT_BASE_STYLE = MOBILE_LAYOUT.matches ? LIGHT_BASE_STYLE : DARK_BASE_STYLE;
const pageParameters = new URLSearchParams(window.location.search);
const askedStyle = pageParameters.get("style");

// A timeless map: the base map is today's (borders, roads, airports, today's names), so only the layers of nature are
// kept, a geography almost the same in 1600-1900. An ALLOW list, layer ids read from the bright style (2026-11-14):
// a layer added to the style later stays hidden. Canals are left out (mostly built later), seas and rivers keep their
// names. ?modern in the address shows the whole base map, to compare.
const TIMELESS_LAYERS = [
  "background", "landcover-glacier", "landcover-wood", "landcover-grass", "landcover-ice-shelf", "landcover-sand",
  "water", "water-intermittent", "waterway-river", "waterway-river-intermittent", "waterway-other",
  "waterway-other-intermittent", "waterway_line_label", "water_name_point_label", "water_name_line_label",
];
const SHOW_MODERN_MAP = pageParameters.has("modern");
const BASE_STYLE_NAME = BASE_STYLES.includes(askedStyle) ? askedStyle : DEFAULT_BASE_STYLE;
const BASE_STYLE_URL = BASE_STYLE_ROOT + BASE_STYLE_NAME;
// The base styles with a dark background. On them the labels drawn by the page (stop names, life marks, places of the
// year) turn light: dark text with a white halo, made for a light map, faded into the dark one (style.css, .theme-dark).
const DARK_BASE_STYLES = ["dark", "fiord"];
const DARK_THEME_CLASS = "theme-dark";
document.documentElement.classList.toggle(DARK_THEME_CLASS, DARK_BASE_STYLES.includes(BASE_STYLE_NAME));
// Colours that replace the ones of a base style, per style, layer id and paint property. Fiord as served: land
// (background) #45516E, sea (water) #38435C, read 2026-12-05: too close, land and sea did not part on a phone. The land
// lighter and the sea darker, same blue-grey hue. Tune these two on the phone, in daylight.
const FIORD_LAND_COLOR = "#5a6787";
const FIORD_WATER_COLOR = "#1f2638";
const STYLE_COLOR_OVERRIDES = {
  fiord: {
    background: { "background-color": FIORD_LAND_COLOR },
    water: { "fill-color": FIORD_WATER_COLOR },
  },
};

// First view: Western Europe, where most of the encounters are (Paris holds 405 of 1,026).
// MapLibre wants [longitude, latitude].
const START_CENTER = [8, 48];
// Zoom level of the first view: about the whole of Europe on a laptop screen.
const START_ZOOM = 3.5;

// The API on the VPS (since 2026-11-26), behind Caddy: HTTPS on the bare IP, a Let's Encrypt IP certificate. It changes
// together with connect-src in the CSP of index.html (and with the Caddyfile, if the IP ever changes). To try a change
// of the API at home: uvicorn on port 8000, "http://127.0.0.1:8000" here and in connect-src.
const API_BASE_URL = "https://45.95.174.89";
// The person of the scene: ?person=<QID> in the address (set by the search), else Verdi, the test person of the whole
// chain (0 documented, 22 plausible encounters). Only a QID is accepted: the value goes into the API URL.
const DEFAULT_PERSON_QID = "Q7317";
const QID_PATTERN = /^Q[0-9]+$/;
const askedPerson = pageParameters.get("person") ?? "";
const PERSON_QID = QID_PATTERN.test(askedPerson) ? askedPerson : DEFAULT_PERSON_QID;
// ?year=<year> in the address: the clock of the scene starts there (kept inside the life of the person). It does not
// filter the search: only a year chosen by hand does (chooseYear). Up to four digits: the years of the corpus run from
// about 1600 to the 1970s.
const YEAR_PATTERN = /^[0-9]{1,4}$/;
const askedYear = pageParameters.get("year") ?? "";
const START_YEAR = YEAR_PATTERN.test(askedYear) ? Number(askedYear) : null;
// Years only, never months or days: the dates of the data are years (spec.md, "Year view"). An old ?month= in the
// address is ignored, and dropped at the next change of the year.
// The view, the flag "Person | Year" of the search: ?view=year in the address gives the year view (a still picture of
// the encounters of a year, spec.md "Year view"); no parameter gives the person view (the animated life). A change of
// view loads the page again, like a change of person: the scene is built once per page.
const VIEW_YEAR = "year";
const YEAR_VIEW = pageParameters.get("view") === VIEW_YEAR;
// From the person view to the year view the page keeps who and where: ?person, ?year (the year of the clock) and
// ?place=<QID> (where the person was then), written by setupViewFlag. The year view opens with that person chosen at
// that place (initialSelection), once, at the first year shown. Only a QID is accepted, as for ?person.
const PLACE_PARAMETER = "place";
const askedPlace = pageParameters.get(PLACE_PARAMETER) ?? "";
let initialYearChoice = YEAR_VIEW && pageParameters.has("person")
  ? { person: PERSON_QID, place: QID_PATTERN.test(askedPlace) ? askedPlace : null }
  : null;
// Levels asked to the API, chosen with ?level=<choice> in the address (the selector of the time bar sets it): one level
// alone, or all of them. "all" is every level loaded: "possible" joins it when it is loaded.
// The default depends on the view (a ?level in the address always wins, so a shared link keeps its levels):
// - person view: all, since Verdi, the default person, has no documented encounter;
// - year view: documented only, the certain dates first; the busiest year and the year list are then the documented ones.
// The names of the levels on screen say what a level measures, how sure the dates are, never that two people met:
// "documented" under a face read as "a documented meeting" (2026-12-04). The data and the API keep documented,
// plausible, possible. LEVEL_SHORT_NAMES: under a face on the map, where the label is 110 px wide (style.css,
// .figure-name) and "APPROXIMATE DATES" goes to a second line.
const LEVEL_NAMES = { documented: "Certain dates", plausible: "Approximate dates", possible: "Possible" };
const LEVEL_SHORT_NAMES = { documented: "Certain dates", plausible: "Approx. dates", possible: "Possible" };
const LEVEL_CHOICES = {
  documented: { levels: ["documented"], label: LEVEL_NAMES.documented },
  plausible: { levels: ["plausible"], label: LEVEL_NAMES.plausible },
  all: { levels: ["documented", "plausible"], label: "All" },
};
const PERSON_DEFAULT_LEVEL_CHOICE = "all";
const YEAR_DEFAULT_LEVEL_CHOICE = "documented";
const DEFAULT_LEVEL_CHOICE = YEAR_VIEW ? YEAR_DEFAULT_LEVEL_CHOICE : PERSON_DEFAULT_LEVEL_CHOICE;
const askedLevel = pageParameters.get("level") ?? "";
const LEVEL_CHOICE = Object.hasOwn(LEVEL_CHOICES, askedLevel) ? askedLevel : DEFAULT_LEVEL_CHOICE;
const LEVELS = LEVEL_CHOICES[LEVEL_CHOICE].levels;
// The area of the people listed by the search (spec.md, "Areas"): ?area=<key> in the address, the keys of `area` in
// /entries. Only in the person view: it narrows the list of people, never the encounters, and the scene ignores it. No
// reload: the list is filtered in the browser; a change of person keeps it (open() starts from the current address).
// No ?area: the select shows the area of the person of the scene (an example of the introduction, a shared link), so
// the select and the person always agree. "All" chosen by hand is written as ?area=all, so it stays on a change of
// person.
const AREA_LABELS = {
  letters: "Letters",
  politics_law: "Politics, law",
  science: "Science",
  arts: "Arts",
  music: "Music",
  humanities: "Humanities",
  military_exploration: "Military, explorers",
  other: "Other",
};
const AREA_PARAMETER = "area";
// The first option of the select: no area, every person; in the address ALL_AREAS_PARAMETER.
const ALL_AREAS = "";
const ALL_AREAS_PARAMETER = "all";
const ALL_AREAS_LABEL = "All";
const askedArea = pageParameters.get(AREA_PARAMETER) ?? "";

// Colours (placeholders until the design): the track of the person, and the ring of the people met by level.
const TRACK_COLOR = "#c0392b";
// One hue per level, so the level reads at a glance (two blues were too close): green documented (certain), blue
// plausible, grey possible; none is the red of the track. Each is dark enough for white text (the name label,
// style.css): contrast with white 5.3, 5.5 and 5.5 (WCAG AA asks 4.5).
const ENCOUNTER_COLORS = { documented: "#1e7b4f", plausible: "#2e6da4", possible: "#5f6b6d" };
// The legend of the levels (setupLegend), strongest level first. What all levels share is said once, on top
// (LEGEND_NOTE); each level says only what sets it apart: how sure the dates are. "possible" is in it but never shown
// yet (not loaded).
const LEGEND_NOTE = "Every encounter: both in the same place in the same years. The level says they could have met, "
  + "not whether they did: read the sources.";
const LEGEND = [
  { level: "documented", label: LEVEL_NAMES.documented, text: "From Wikidata on both sides." },
  { level: "plausible", label: LEVEL_NAMES.plausible,
    text: "At least one side read from the text of Wikipedia, or one arrived in the year the other left." },
  { level: "possible", label: LEVEL_NAMES.possible, text: "The dates only allow it. Not shown yet." },
];
const NOT_LOADED_TITLE = "Not loaded yet";
// Sizes in pixels.
const TRACK_STOP_RADIUS = 5;
// The city where the person is now: a ring around its stop, wider than the stop and thinner than a face ring.
const CURRENT_STOP_RADIUS = 11;
const CURRENT_STOP_RING_WIDTH = 3;
// The timeless map has no city names: the stops of the track get their own label, to the RIGHT of the point (style.css),
// so the face and the name of the person standing on the stop never cover it (below the point they did).
// Two stops closer than this on screen, in pixels, share ONE label: a name is about 60 px wide and 14 px tall, so
// closer labels overlap. Recomputed at every zoom: close at Europe scale, apart zoomed in.
const LABEL_MERGE_PIXELS = 60;
// A shared label shows one name and how many more ("Milan +5"): the whole list on one line ran over the other labels
// and the faces (the north of Italy for Verdi). The list is in the tooltip; zooming in splits the group.
const MORE_NAMES_PREFIX = " +";
const LABEL_SEPARATOR = " \u00B7 "; // " · ", between the names of the tooltip
// A phone has no hover, so no tooltip: a tap (or a click) on a shared label opens the list of its names, one per line
// (style.css, .stop-label-open), and a second tap closes it.
const OPEN_LABEL_SEPARATOR = "\n";
// The label of the place where the person of the scene is now (person view), or of the place chosen (year view): the
// faces met sit above it, and next to another label they looked as if they were in that other city (2026-12-05).
// style.css, .stop-label-current.
const CURRENT_LABEL_CLASS = "stop-label-current";
// The title of the browser tab: "<person> · Coeval Atlas" (the page title on screen is the site only, index.html).
const SITE_NAME = "Coeval Atlas";
const TITLE_SEPARATOR = " \u00B7 "; // " · "
// The people met on screen at one place sit in rows ABOVE it, so the person of the scene keeps the place itself and
// no name label (under each face) falls on another face. Pixels, from the point of the place to the centre of a face.
// Under the name of a person met, two short lines: the level ("APPROX. DATES") and the year of the meeting ("1851").
// On one line they wrapped anyway and made the label wider than a seat.
const META_LINE_PIXELS = 14;
const META_LINES = 2;
// A face (36 px), its name label (up to two lines, about 30 px) and a gap.
const FACE_AND_NAME_PIXELS = 72;
// Extra distance of the first row from the place: the name labels of the faces and of the person on the point covered
// most of the short leader lines (2026-12-05, Verdi in Paris 1867); this much of line stays free between them.
const LEADER_FREE_PIXELS = 40;
// First row: a face with its name, meta line and gap stays above the face on the point, plus the free leader line.
const FIRST_ROW_OFFSET = FACE_AND_NAME_PIXELS + META_LINES * META_LINE_PIXELS + LEADER_FREE_PIXELS;
// Distance between two rows: the same height.
const ROW_SPACING = FACE_AND_NAME_PIXELS + META_LINES * META_LINE_PIXELS;
// Distance between two faces of a row: the widest name label (110 px, style.css) plus a gap of 10 px, so the labels
// side by side never touch (100 px let two wide labels overlap in Paris).
const COLUMN_SPACING = 120;
// Most faces per row: four rows of labels already span most of a laptop map; more go to the next row up. On a narrow
// map fewer (seatsPerRow): 4 seats are 480 px, off a phone of 390 px (Paris 1842).
const MAX_PER_ROW = 4;
// Fewest faces per row: one, even on a map narrower than a seat.
const MIN_PER_ROW = 1;
// Portraits served with the site (src/retrieval/portraits.py): the index with the credits, and the folder of the
// images. Paths relative to the page.
const PORTRAITS_DIR = "portraits/";
const PORTRAITS_INDEX_URL = `${PORTRAITS_DIR}portraits.json`;
// Letters shown when a person has no portrait: the first letter of the first and of the last name word.
const INITIALS_COUNT = 2;
// Speed of the clock while the person is still at a stop: years of the life per second of screen time.
const YEARS_PER_SECOND = 1.5;
// Screen time of one trip, whatever its length in years: at YEARS_PER_SECOND a trip of a quarter of a year lasted
// a sixth of a second and looked like a jump. The clock slows down during a trip (tripYearsAt in animation.js).
const TRIP_SECONDS = 1.2;
// Longest step of the clock in one frame, in seconds: after a hidden tab or a slow frame the person does not jump.
const MAX_FRAME_SECONDS = 0.1;
// When a person met appears the clock stops this long, in seconds, so the meeting can be seen (the pulse runs on).
// 4 s since the label also carries the level and the year (3 s before).
const MEETING_PAUSE_SECONDS = 4;
const MILLISECONDS_PER_SECOND = 1000;
// Room left around the scene when the map zooms on it, in pixels.
const FIT_PADDING = 60;
// Time of the camera move after a jump of the clock (drag released, ticks, buttons), in seconds: slow enough to follow
// with the eyes (0.6 s felt like a jolt). A camera move at the start of a trip takes TRIP_SECONDS, in step with the person.
const CAMERA_JUMP_SECONDS = 1;
// Room left around the points when the camera follows, in pixels: twice FIT_PADDING, so after a move the person has
// space ahead and the camera moves less often.
const FOLLOW_PADDING = 2 * FIT_PADDING;

const map = new MapLibreMap({
  container: "map",
  style: BASE_STYLE_URL,
  center: START_CENTER,
  zoom: START_ZOOM,
  // One world only: by default MapLibre draws copies of the world left and right, so zoomed out the same places (and
  // their HTML markers) showed twice (2026-12-06). Read in maplibre-gl.mjs 6.16.0: renderWorldCopies, default true.
  renderWorldCopies: false,
});

// Errors of MapLibre (style, tiles, worker) go to the console, so a blocked request is easy to see. Before the style
// has loaded an error means no map at all (an ad blocker blocked tiles.openfreemap.org, seen 2026-11-15: the "load"
// event never comes): the notice says so. After it, a single missing tile is no reason to cover the map.
let styleLoaded = false;
map.on("error", (event) => {
  console.error("MapLibre error:", event.error);
  if (!styleLoaded) {
    // No map, so no scene will be drawn: the bar stops loading too.
    timebar.classList.remove("loading");
    clockDate.textContent = "The map could not be loaded";
    showLoadError("map", true);
  }
});

// A slow answer: on Azure the API scaled to zero (measured 2026-11-16: 42 s cold, 0.2 s warm); on the VPS it is always
// on, but a slow network or a slow Aura can still keep a call waiting. Every API call goes through apiFetch: when a
// request is still waiting after SLOW_RESPONSE_SECONDS, a small panel says the server is waking up, so the page does
// not look stuck; it goes as soon as no API request is waiting. No extra ping: the page already asks /entries, /years
// and the scene at once when it opens, and the first of them wakes the server.
const SLOW_RESPONSE_SECONDS = 3;
const WAKING_TEXT = "Waking up the server...";
const WAKING_HINT = "The first visit after a pause can take up to a minute.";
// API requests sent and not answered yet, and the timer that shows the panel (null when none is waiting).
let pendingRequests = 0;
let slowTimer = null;
// The panel, built here (no change to index.html): the text classes of the notice, its own box in style.css.
const wakingPanel = makeElement("div", "");
wakingPanel.id = "waking";
wakingPanel.hidden = true;
wakingPanel.append(makeElement("p", "notice-text", WAKING_TEXT), makeElement("p", "notice-hint", WAKING_HINT));
document.body.append(wakingPanel);

// fetch on the API: `path` starts with "/". The timer starts with the first request of a batch and is cleared when the
// last one is answered; a request that fails (blocked, no network) also hides the panel, the error notice follows.
async function apiFetch(path) {
  pendingRequests += 1;
  if (slowTimer === null) {
    slowTimer = setTimeout(() => {
      wakingPanel.hidden = false;
    }, SLOW_RESPONSE_SECONDS * MILLISECONDS_PER_SECOND);
  }
  try {
    return await fetch(`${API_BASE_URL}${path}`);
  } finally {
    pendingRequests -= 1;
    if (pendingRequests === 0) {
      clearTimeout(slowTimer);
      slowTimer = null;
      wakingPanel.hidden = true;
    }
  }
}

// The scene of one person from the API: people, places, stays, encounters (see src/api/scene.py).
async function fetchPersonScene(qid, levels) {
  const parameters = new URLSearchParams({ person: qid });
  for (const level of levels) {
    parameters.append("level", level);
  }
  const response = await apiFetch(`/scene?${parameters}`);
  if (!response.ok) {
    throw new Error(`API ${response.status}: ${await response.text()}`);
  }
  return response.json();
}

function point(place, properties) {
  return { type: "Feature", geometry: { type: "Point", coordinates: [place.lon, place.lat] }, properties };
}

// The stops of the track as GeoJSON, one point per place. No line through them: drawn whole, the line of a life with
// year-grain dates is a tangle; the trail behind the moving person will show the way instead.
function trackFeatures(plan, places) {
  const qids = [...new Set(plan.arrivals.map((arrival) => arrival.place))];
  const stops = qids.map((qidOfPlace) => point(places.get(qidOfPlace), { name: places.get(qidOfPlace).name }));
  return { stops: { type: "FeatureCollection", features: stops } };
}

// The index of the portraits ({QID: {file, artist, licence...}}). Without it every person shows initials.
async function fetchPortraits() {
  try {
    const response = await fetch(PORTRAITS_INDEX_URL);
    return response.ok ? await response.json() : {};
  } catch (error) {
    console.error("Portraits:", error);
    return {};
  }
}

// "Giuseppe Verdi" -> "GV"; one word -> its first letter.
function initials(name) {
  const words = name.split(/\s+/).filter((word) => word.length > 0);
  const chosen = words.length < INITIALS_COUNT ? words : [words[0], words[words.length - 1]];
  return chosen.map((word) => word[0].toUpperCase()).join("");
}

// The round face of a person: the portrait cropped by style.css (.face), or the initials on `color` without a
// portrait. Used on the map (figureElement) and in the card (cardSide). Built with DOM calls, never innerHTML.
function faceElement(name, portrait, color) {
  const face = document.createElement("div");
  face.className = "face";
  // The ring colour on the face itself: in the card there is no figure wrapper to inherit it from.
  face.style.setProperty("--ring", color);
  if (portrait) {
    const image = document.createElement("img");
    image.src = PORTRAITS_DIR + portrait.file;
    image.alt = name;
    face.appendChild(image);
  } else {
    face.classList.add("face-initials");
    face.style.backgroundColor = color;
    face.textContent = initials(name);
  }
  return face;
}

// A person on the map: a wrapper (the Marker element) holding the face and the name under it. The Marker sets the
// transform AND the opacity of its own element (option `opacity`, read in maplibre-gl.mjs), so whatever we fade or
// pulse lives inside, never on the wrapper. Built with DOM calls, never innerHTML: names come from the data.
function figureElement(person, portrait, color) {
  const figure = document.createElement("div");
  figure.className = "figure";
  // A CSS variable, read by style.css for the ring and the pulse (set through the CSSOM: allowed by the CSP).
  figure.style.setProperty("--ring", color);
  const face = faceElement(person.name, portrait, color);
  face.title = person.name;
  const name = document.createElement("div");
  name.className = "figure-name";
  name.textContent = person.name;
  figure.append(face, name);
  return figure;
}

// [[west, south], [east, north]] around [lon, lat] points.
function boundsOf(points) {
  const longitudes = points.map(([lon]) => lon);
  const latitudes = points.map(([, lat]) => lat);
  return [[Math.min(...longitudes), Math.min(...latitudes)], [Math.max(...longitudes), Math.max(...latitudes)]];
}

// [[west, south], [east, north]] around every place of the scene.
function sceneBounds(places) {
  return boundsOf([...places.values()].map((place) => [place.lon, place.lat]));
}

// The panels over the map: the title and the search at the top, the time bar at the bottom. A point under them is on
// the map but not on screen for the eye (Mozart in Vienna under the time bar).
const topPanels = [document.getElementById("title"), document.getElementById("search")];
const bottomPanel = document.getElementById("timebar");

// Pixels covered by the panels at the top and at the bottom of the map, measured now (the window can change size).
function coveredEdges() {
  const box = map.getContainer().getBoundingClientRect();
  const top = Math.max(...topPanels.map((panel) => panel.getBoundingClientRect().bottom)) - box.top;
  const sheet = document.getElementById("card");
  const bottomPanels = MOBILE_LAYOUT.matches && !sheet.hidden ? [bottomPanel, sheet] : [bottomPanel];
  const bottom = box.bottom - Math.min(...bottomPanels.map((panel) => panel.getBoundingClientRect().top));
  return { top: Math.max(0, top), bottom: Math.max(0, bottom) };
}

// Smallest free band, in pixels, that fitBounds must keep for the points: a face with its name label.
const MIN_FREE_PIXELS = FACE_AND_NAME_PIXELS;

// The padding of fitBounds: `room` pixels around the points, plus the panels at the top and at the bottom. In a short
// window (the dev tools open) panels plus room left no space and MapLibre refused ("Map cannot fit within canvas"):
// the room shrinks first, then the panels are ignored, so a band of MIN_FREE_PIXELS always stays.
function panelPadding(room) {
  const canvas = map.getContainer();
  let { top, bottom } = coveredEdges();
  if (canvas.clientHeight - top - bottom < MIN_FREE_PIXELS) {
    top = 0;
    bottom = 0;
  }
  const vertical = Math.max(0, Math.min(room, (canvas.clientHeight - top - bottom - MIN_FREE_PIXELS) / 2));
  const horizontal = Math.max(0, Math.min(room, (canvas.clientWidth - MIN_FREE_PIXELS) / 2));
  return { top: top + vertical, bottom: bottom + vertical, left: horizontal, right: horizontal };
}

// A point counts as visible only in the free part of the map: between the panels, and at least FIT_PADDING from
// every edge, so the face and the name label under it are not cut either.
function freelyVisible(lngLat) {
  const { top, bottom } = coveredEdges();
  const { x, y } = map.project(lngLat);
  const canvas = map.getContainer();
  return x >= FIT_PADDING && x <= canvas.clientWidth - FIT_PADDING
    && y >= top + FIT_PADDING && y <= canvas.clientHeight - bottom - FIT_PADDING;
}

// Moves the camera only if some of `points` are off screen or under a panel: frames them all in the free part of the
// map, with the zoom of the user as a ceiling, so the map pans when they fit at that zoom and zooms out only as much
// as needed. Never zooms in. One point gives an empty box: fitBounds then stops at the ceiling, which centres the
// point in the free part at the zoom of the user.
// linear: a straight glide (easeTo). The default of fitBounds is a flight (flyTo) that zooms out and back in on the
// way: too much motion for a camera that moves at every trip.
function keepOnScreen(points, seconds) {
  if (points.every(freelyVisible)) {
    return;
  }
  map.fitBounds(boundsOf(points), {
    padding: panelPadding(FOLLOW_PADDING), maxZoom: map.getZoom(), duration: seconds * MILLISECONDS_PER_SECOND,
    linear: true,
  });
}

// Years of the life per second of screen time at `clock`: slower during a trip, so it lasts TRIP_SECONDS.
function speedAt(plan, clock) {
  const trip = tripYearsAt(plan, clock);
  return trip > 0 ? trip / TRIP_SECONDS : YEARS_PER_SECOND;
}

// Faces per row on this map: as many seats (COLUMN_SPACING each) as fit in its width, SEAT_MARGIN_PIXELS kept on each
// side, between MIN_PER_ROW and MAX_PER_ROW. Measured at every placement: the window can change size.
function seatsPerRow() {
  const room = map.getContainer().clientWidth - 2 * SEAT_MARGIN_PIXELS;
  return Math.max(MIN_PER_ROW, Math.min(MAX_PER_ROW, Math.floor(room / COLUMN_SPACING)));
}

// Pixel offset of seat `index` of `count` above a place: rows of at most seatsPerRow(), each row centred on the place,
// the first row nearest to it (y grows downwards on screen, so up is negative).
function seatOffset(index, count) {
  const perRow = seatsPerRow();
  const row = Math.floor(index / perRow);
  const inRow = Math.min(perRow, count - row * perRow);
  const column = index % perRow;
  return [(column - (inRow - 1) / 2) * COLUMN_SPACING, -(FIRST_ROW_OFFSET + row * ROW_SPACING)];
}

// The faces on screen at each place share the seats: called when one appears or goes, so the seats are always for
// the faces actually there (16 meetings in Paris over a life, a few at a time).
function placeSeats(met) {
  const shownPerPlace = new Map();
  for (const face of met) {
    if (face.shown) {
      const list = shownPerPlace.get(face.meeting.place) ?? [];
      list.push(face);
      shownPerPlace.set(face.meeting.place, list);
    }
  }
  for (const list of shownPerPlace.values()) {
    list.forEach((face, index) => {
      // The seat itself: read by keepSeatsOnScreen; nudgeSeats places the face there, or beside it.
      face.offset = seatOffset(index, list.length);
    });
  }
  nudgeSeats(met);
}

// Half a face (36 px, style.css): from the centre of a seat to the top of its face.
const FACE_HALF_PIXELS = 18;
// Gap between a face on screen and a panel or the edge of the map, so the two never touch.
const SEAT_MARGIN_PIXELS = 12;

// The faces met sit in rows ABOVE their place, a fixed number of pixels away: with the place low on the map they
// went under the search (Alexander I over Napoleon at Erfurt). When the faces on screen change, the map pans just
// enough to bring all of them, and the person of the scene with its name, into the free part of the map (between the
// panels, coveredEdges). Pan only: a zoom does not help, the seats are in pixels. If a camera move is running (a jump
// of the clock glides to the person), the check waits for its end, else it would measure the old view.
function keepSeatsOnScreen(met) {
  const shown = met.filter((face) => face.shown);
  if (shown.length === 0) {
    return;
  }
  if (map.isMoving()) {
    map.once("moveend", () => keepSeatsOnScreen(met));
    return;
  }
  const { top, bottom } = coveredEdges();
  const canvas = map.getContainer();
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const face of shown) {
    const place = map.project(face.lngLat);
    const [dx, dy] = face.offset;
    minX = Math.min(minX, place.x + dx - COLUMN_SPACING / 2);
    maxX = Math.max(maxX, place.x + dx + COLUMN_SPACING / 2);
    minY = Math.min(minY, place.y + dy - FACE_HALF_PIXELS);
    // The person of the scene stands on the place, its name under the face.
    maxY = Math.max(maxY, place.y + FACE_AND_NAME_PIXELS);
  }
  const free = {
    left: SEAT_MARGIN_PIXELS,
    right: canvas.clientWidth - SEAT_MARGIN_PIXELS,
    top: top + SEAT_MARGIN_PIXELS,
    bottom: canvas.clientHeight - bottom - SEAT_MARGIN_PIXELS,
  };
  // How far the content must move (positive: right or down). Too wide or too tall to fit: the top and the left win,
  // where the faces met are.
  const shiftX = minX < free.left ? free.left - minX : Math.min(0, free.right - maxX);
  const shiftY = minY < free.top ? free.top - minY : Math.min(0, free.bottom - maxY);
  if (shiftX !== 0 || shiftY !== 0) {
    // panBy moves the centre of the map: the content moves the other way.
    map.panBy([-shiftX, -shiftY], { duration: CAMERA_JUMP_SECONDS * MILLISECONDS_PER_SECOND });
  }
}

// The leader line of a face met: from the place of the meeting to the centre of the face, along the seat offset.
// At Europe scale a seat is hundreds of kilometres away from its place (Sand over the North Sea while she meets
// Chopin in Paris): the line says where the meeting is. It starts under the face of the person of the scene, who
// stands on that place, and ends under the face met.
function pointLeader(line, [dx, dy]) {
  line.style.width = `${Math.hypot(dx, dy)}px`;
  line.style.transform = `rotate(${Math.atan2(dy, dx)}rad)`;
}

// The faces on the map that nudgeSeats keeps inside it: the people met of the person view, or the people at the place
// chosen in the year view. Set by drawPersonScene and showPlaceOnMap, emptied by clearYearFaces.
let seatedFaces = [];

// The pan of keepSeatsOnScreen cannot always bring a row of faces on screen: with one world only (renderWorldCopies
// false) MapLibre stops the camera at the edge of the world (2026-12-19, Chaplin in Los Angeles 1940 zoomed out: 120 px
// asked, about 73 given). So at every move of the map the faces of each place slide sideways by what still sticks out,
// their leader lines with them; while a pan brings them in, the slide goes back to 0 by itself. Sideways only: a row
// pushed down would fall on the person of the scene. Each face: {shown, lngLat, offset (its seat), marker, leader}.
function nudgeSeats(faces) {
  const perPlace = new Map();
  for (const face of faces) {
    if (face.shown) {
      const key = face.lngLat.join();
      perPlace.set(key, [...(perPlace.get(key) ?? []), face]);
    }
  }
  const right = map.getContainer().clientWidth - SEAT_MARGIN_PIXELS;
  for (const group of perPlace.values()) {
    const placeX = map.project(group[0].lngLat).x;
    const seatsX = group.map((face) => face.offset[0]);
    const minX = placeX + Math.min(...seatsX) - COLUMN_SPACING / 2;
    const maxX = placeX + Math.max(...seatsX) + COLUMN_SPACING / 2;
    // Too wide to fit: the left wins, as in keepSeatsOnScreen.
    const shift = minX < SEAT_MARGIN_PIXELS ? SEAT_MARGIN_PIXELS - minX : Math.min(0, right - maxX);
    for (const face of group) {
      const [dx, dy] = face.offset;
      face.marker.setOffset([dx + shift, dy]);
      pointLeader(face.leader, [dx + shift, dy]);
    }
  }
}
map.on("move", () => nudgeSeats(seatedFaces));

// One hidden figure per meeting at its place. The ring is solid for documented, dashed for plausible (style.css).
// Under the name, one per line: the level, in capitals, and the year the meeting comes on screen (its first
// moment, the date of its tick in the time bar). A meeting never on screen has no moment and shows the level only.
function meetingMarkers(scene, qid, plan, places, portraits) {
  const people = new Map(scene.people.map((person) => [person.qid, person]));
  const meetingsOfScene = meetings(scene, qid);
  // The leader lines first, each in its own Marker on the place (a zero-size anchor, like the stop labels): a Marker
  // added earlier sits under the later ones, so EVERY line passes under EVERY face and name label. Inside the Marker
  // of its face a line went over the labels of the faces added after it (Mendelssohn's line across Champollion).
  const leaders = meetingsOfScene.map((meeting) => {
    const anchor = makeElement("div", `leader-anchor figure-met figure-${meeting.level}`);
    anchor.style.setProperty("--ring", ENCOUNTER_COLORS[meeting.level]);
    const line = makeElement("div", "figure-leader");
    anchor.append(line);
    const place = places.get(meeting.place);
    new Marker({ element: anchor }).setLngLat([place.lon, place.lat]).addTo(map);
    return { anchor, line };
  });
  return meetingsOfScene.map((meeting, index) => {
    const color = ENCOUNTER_COLORS[meeting.level];
    const element = figureElement(people.get(meeting.other), portraits[meeting.other], color);
    element.classList.add("figure-met", `figure-${meeting.level}`);
    const moment = meetingMoment(plan, meeting);
    const meta = makeElement("span", "figure-meta");
    meta.append(makeElement("span", "figure-level", LEVEL_SHORT_NAMES[meeting.level]));
    if (moment !== null) {
      meta.append(makeElement("span", "figure-date", clockLabel(moment)));
    }
    element.querySelector(".figure-name").append(meta);
    const leader = leaders[index].line;
    const leaderAnchor = leaders[index].anchor;
    const place = places.get(meeting.place);
    const marker = new Marker({ element }).setLngLat([place.lon, place.lat]).addTo(map);
    const name = people.get(meeting.other).name;
    return {
      meeting, element, marker, leader, leaderAnchor, name, moment, lngLat: [place.lon, place.lat], shown: false,
    };
  });
}

// The clock runs from the first stop to the end of the last one. At each frame the face moves to its place (a Marker
// is moved by the browser with a CSS transform, no trip through the map worker) and each face met is shown or hidden.
// Adding the class again restarts its pulse. A face that appears stops the clock for MEETING_PAUSE_SECONDS.
// "1851" for the clock 1851.45: the year only, the grain of the data (spec.md, "Year view").
function clockLabel(clock) {
  return String(Math.floor(clock));
}

// The time bar under the map: play / pause, previous and next meeting, the date, and a track to drag with the mouse.
// The meetings are ticks on the track. Every position is a pure function of the clock (animation.js), so the clock
// can jump anywhere, backwards too.
const timebar = document.getElementById("timebar");
const clockDate = document.getElementById("clock-date");
const clockPlace = document.getElementById("clock-place");
const clockFill = document.getElementById("clock-fill");
const thumb = document.getElementById("thumb");
const track = document.getElementById("track");
const ticks = document.getElementById("ticks");
const playButton = document.getElementById("play");
const previousButton = document.getElementById("previous-meeting");
const nextButton = document.getElementById("next-meeting");

// The height of the time bar as a CSS variable: on a narrow screen the card sits right above the bar (style.css,
// mobile), and the bar changes height with the view, the loading state and the window. Set through the CSSOM (allowed
// by the CSP); the observer also fires once at the start.
const TIMEBAR_HEIGHT_VARIABLE = "--timebar-height";
new ResizeObserver(() => {
  document.documentElement.style.setProperty(TIMEBAR_HEIGHT_VARIABLE, `${timebar.offsetHeight}px`);
}).observe(timebar);

// On a phone either way up (style.css, Folded time bar) the bar starts folded: play, the year and the place on one row,
// the year always on screen. The button at its top right unfolds the whole bar (the other buttons, the levels, the track
// and the legend) and folds it again. The height changes, so the observer above moves the card with it. On a wider
// screen the class changes nothing and the button is hidden.
const timebarToggle = document.getElementById("timebar-toggle");
const TIMEBAR_FOLDED_CLASS = "timebar-folded";
const UNFOLD_SYMBOL = "▴"; // "▴": the bar opens upwards
const FOLD_SYMBOL = "▾"; // "▾"
const UNFOLD_TITLE = "Show the controls";
const FOLD_TITLE = "Hide the controls";

function setTimebarFolded(folded) {
  timebar.classList.toggle(TIMEBAR_FOLDED_CLASS, folded);
  timebarToggle.textContent = folded ? UNFOLD_SYMBOL : FOLD_SYMBOL;
  timebarToggle.title = folded ? UNFOLD_TITLE : FOLD_TITLE;
  timebarToggle.setAttribute("aria-label", timebarToggle.title);
  timebarToggle.setAttribute("aria-expanded", String(!folded));
}

function setupFoldedTimebar() {
  timebarToggle.addEventListener("click", () => {
    setTimebarFolded(!timebar.classList.contains(TIMEBAR_FOLDED_CLASS));
  });
  setTimebarFolded(true);
}
setupFoldedTimebar();

// The card of an encounter: a panel with the sentences of the sources (src/api/card.py, GET /encounters/{a}/{b}).
const card = document.getElementById("card");
const cardBody = document.getElementById("card-body");
document.getElementById("card-close").addEventListener("click", () => {
  card.hidden = true;
});
// The button that opens the list of the year again (index.html, #sheet-open). On a narrow screen a choice in the list
// closes the card, so the map is free (collapseSheet); this button brings the list back. style.css shows it only there,
// and only while the card is closed.
const sheetOpen = document.getElementById("sheet-open");
sheetOpen.addEventListener("click", () => {
  if (yearList !== null) {
    showYearList(yearList.title, yearList.groups, yearList.stats, yearList.selected, false);
  }
});

// On a narrow screen only: closes the card after a choice in the list of the year, the map is what the choice is for.
function collapseSheet() {
  if (MOBILE_LAYOUT.matches) {
    card.hidden = true;
  }
}

// Cards already asked, by encounter id: a second click does not call the API again.
const cards = new Map();
// "1850-08-01" -> "1850": the dates of the data are years.
const YEAR_LENGTH = 4;

async function fetchCard(id) {
  if (!cards.has(id)) {
    const response = await apiFetch(`/encounters/${id}`);
    if (!response.ok) {
      throw new Error(`API ${response.status}: ${await response.text()}`);
    }
    cards.set(id, await response.json());
  }
  return cards.get(id);
}

// A new element with a class and a text (DOM calls only, never innerHTML: the texts come from the data).
function makeElement(tag, className, text) {
  const node = document.createElement(tag);
  node.className = className;
  if (text !== undefined) {
    node.textContent = text;
  }
  return node;
}

// Hosts a link built from data may open. Read on the data 2026-11-16: the API gives Wikipedia revisions and Wikidata
// pages, portraits.json (Commons) gives file pages and licences on creativecommons.org and flickr.com; the credits of
// the map add their own sites, the links to the author (AUTHOR_LINKS) GitHub, LinkedIn and the blog. A host not listed
// gives plain text, never a link.
const ALLOWED_LINK_HOSTS = new Set([
  "en.wikipedia.org", "www.wikidata.org", "commons.wikimedia.org", "creativecommons.org", "www.flickr.com",
  "maplibre.org", "openfreemap.org", "openmaptiles.org", "www.openstreetmap.org",
  "github.com", "www.linkedin.com", "francescopaolol.github.io",
]);
// The scheme of every link we write. http on an allowed host is upgraded to it (some Commons licence URLs are http).
const SECURE_SCHEME = "https:";
const UPGRADED_SCHEME = "http:";

// The URL to put in href, or null: only http(s) on an allowed host, always written as https. Defence in depth: the CSP
// (script-src 'self', no 'unsafe-inline') already blocks javascript: URLs; this keeps a bad value from the data out of
// the page even if the CSP changes one day.
function safeLinkUrl(url) {
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  if (parsed.protocol !== SECURE_SCHEME && parsed.protocol !== UPGRADED_SCHEME) {
    return null;
  }
  if (!ALLOWED_LINK_HOSTS.has(parsed.hostname)) {
    return null;
  }
  parsed.protocol = SECURE_SCHEME;
  return parsed.href;
}

// A link that opens in a new tab, with no access back to this page (noopener) and no referrer. A URL refused by
// safeLinkUrl gives the text alone, and a warning in the console.
function makeLink(className, text, url) {
  const safe = safeLinkUrl(url);
  if (safe === null) {
    console.warn("Link refused:", url);
    return makeElement("span", className, text);
  }
  const link = makeElement("a", className, text);
  link.href = safe;
  link.target = "_blank";
  link.rel = "noopener noreferrer";
  return link;
}

// The English Wikipedia article of a person from its QID alone: a Wikidata page that redirects to the article linked
// to the item (no title needed, no API change).
const WIKIPEDIA_BY_QID = "https://www.wikidata.org/wiki/Special:GoToLinkedPage/enwiki/";

// null for a value that is not a QID: the QID of a side comes from the scene, not from the address.
function wikipediaUrl(qid) {
  return QID_PATTERN.test(qid) ? WIKIPEDIA_BY_QID + qid : null;
}

// The name of a person as a link to their article that asks first (askToOpen), like the face of the person of the
// scene. Still a real link: the address shows under the mouse, and a middle click opens it with no question.
// A refused URL gives the name alone, with no click.
function articleLink(className, name, qid) {
  const link = makeLink(className, name, wikipediaUrl(qid));
  if (!(link instanceof HTMLAnchorElement)) {
    return link;
  }
  link.addEventListener("click", (event) => {
    event.preventDefault();
    askToOpen(`the Wikipedia article of ${name}`, link.href);
  });
  return link;
}

// The portraits of the scene ({QID: {artist, licence, licence_url, page...}}, src/retrieval/portraits.py): set when the
// scene is loaded, read by the card for the credits.
let portraitIndex = {};
const UNKNOWN_ARTIST = "Unknown author";
const CREDIT_SEPARATOR = " · "; // " · "

// "Portrait: Ferdinand Mulnier · Public domain · Commons": the author, the licence (a link when Commons gives its URL)
// and the file page on Commons, which holds the full terms. Some licences (CC BY, CC BY-SA) ask for this attribution.
// `label` starts the line: "Portrait" in the card, the name of the person in the credits (`linked`: the name is a link
// to the person's article). No portrait: no line.
function portraitCredit(qid, label = "Portrait", linked = false) {
  const portrait = portraitIndex[qid];
  if (portrait === undefined) {
    return null;
  }
  const line = makeElement("div", "card-credit");
  line.append(linked ? articleLink("card-link", label, qid) : label, `: ${portrait.artist || UNKNOWN_ARTIST}`);
  if (portrait.licence) {
    line.append(CREDIT_SEPARATOR);
    line.append(portrait.licence_url ? makeLink("card-link", portrait.licence, portrait.licence_url) : portrait.licence);
  }
  line.append(CREDIT_SEPARATOR, makeLink("card-link", "Commons", portrait.page));
  return line;
}

// The licences of the texts and data in the card, once at its foot. Each quotation already links its exact revision.
const WIKIPEDIA_URL = "https://en.wikipedia.org/";
const CC_BY_SA_URL = "https://creativecommons.org/licenses/by-sa/4.0/";
const WIKIDATA_URL = "https://www.wikidata.org/";
const CC0_URL = "https://creativecommons.org/publicdomain/zero/1.0/";

function cardAttribution() {
  const line = makeElement("p", "card-attribution", "Quotations from ");
  line.append(
    makeLink("card-link", "English Wikipedia", WIKIPEDIA_URL), " (", makeLink("card-link", "CC BY-SA 4.0", CC_BY_SA_URL),
    "), each linked to its revision. Data from ", makeLink("card-link", "Wikidata", WIKIDATA_URL), " (",
    makeLink("card-link", "CC0", CC0_URL), ").",
  );
  return line;
}

// The people of the scene, for the credits of their portraits: set by drawPersonScene, and by showYear for the window
// shown (empty when the window has no encounter).
let scenePeople = [];
// The map and its library: the same names as the attribution control at the bottom right of the map, with links.
const MAP_CREDITS = [
  ["MapLibre GL JS", "https://maplibre.org/", " (BSD-3-Clause), base map from "],
  ["OpenFreeMap", "https://openfreemap.org/", ", "],
  ["OpenMapTiles", "https://openmaptiles.org/", ", data "],
  ["© OpenStreetMap contributors", "https://www.openstreetmap.org/copyright", "."],
];

// The versions of the three parts, each with its own (spec.md, "Versioning"): the site (UI_VERSION), the API and the
// data (GET /version, src/api/main.py). Asked once, at the first opening of the credits, not with the page: few
// visitors open them. A failed call is asked again at the next opening.
const VERSION_LOADING = "...";
// The data have no version when Aura holds no Meta node (a load broken halfway): the API answers null.
const VERSION_UNKNOWN = "unknown";
const VERSION_NOT_REACHED = "not reached";
// The line of the credits that opens the privacy notice (index.html, #privacy).
const PRIVACY_TEXT = "How visits are counted, and what is logged";
let versionsReady = null;

async function fetchVersions() {
  const response = await apiFetch(`/version`);
  if (!response.ok) {
    throw new Error(`API ${response.status}: ${await response.text()}`);
  }
  return response.json();
}

// "Site 0.1.0 · API 0.2.0 · Data data-20261115T2011Z".
function versionsText(api, data) {
  return `Site ${UI_VERSION}${CREDIT_SEPARATOR}API ${api}${CREDIT_SEPARATOR}Data ${data}`;
}

// The line of the versions: the site at once, API and data filled when /version answers. Texts from the API go in
// with textContent, like every text from the data.
function versionsLine() {
  const line = makeElement("p", "card-attribution", versionsText(VERSION_LOADING, VERSION_LOADING));
  versionsReady ??= fetchVersions().catch((error) => {
    versionsReady = null;
    throw error;
  });
  versionsReady
    .then((versions) => {
      line.textContent = versionsText(versions.api, versions.data ?? VERSION_UNKNOWN);
    })
    .catch((error) => {
      console.error("Versions:", error);
      line.textContent = versionsText(VERSION_NOT_REACHED, VERSION_NOT_REACHED);
    });
  return line;
}

// The line that opens the privacy notice: a button in the look of a link (.year-stats-link).
function privacyLine() {
  const line = makeElement("p", "card-attribution");
  const button = makeElement("button", "year-stats-link", PRIVACY_TEXT);
  button.type = "button";
  button.addEventListener("click", openPrivacy);
  line.append(button);
  return line;
}

// The links to the author, the last line of Credits: the public coeval-atlas repository (the only repository linked:
// the API stays private), LinkedIn and the blog. No name and no email. The same three as the static line at the foot of
// the introduction (index.html); their hosts are in ALLOWED_LINK_HOSTS.
const AUTHOR_LINKS = [
  ["Code", "https://github.com/francescopaolol/coeval-atlas"],
  ["LinkedIn", "https://www.linkedin.com/in/francescopl"],
  ["Blog", "https://francescopaolol.github.io/"],
];

// "Code · LinkedIn · Blog", each a link that opens in a new tab.
function authorLine() {
  const line = makeElement("p", "card-attribution");
  AUTHOR_LINKS.forEach(([text, url], index) => {
    if (index > 0) {
      line.append(CREDIT_SEPARATOR);
    }
    line.append(makeLink("card-link", text, url));
  });
  return line;
}

// Every portrait credit, in the public repository next to the files (CREDITS.md, written by portraits.py): the panel
// lists only the people of the scene. github.com is in ALLOWED_LINK_HOSTS (AUTHOR_LINKS).
const ALL_PORTRAITS_URL = "https://github.com/francescopaolol/coeval-atlas/blob/main/portraits/CREDITS.md";

// The line under "Portraits": what the list holds, and the link to every credit. With no portrait listed (the scene
// not loaded yet, or nobody of it with a portrait) only the link.
function portraitsNote(listed) {
  const line = makeElement("p", "card-attribution", listed ? "The people of this scene. " : "");
  line.append(makeLink("card-link", "All the portraits", ALL_PORTRAITS_URL), ".");
  return line;
}

// The credits of the scene in the card panel: the portrait of every person of the scene (in the person view the person
// of the scene first; then by name), the licences of texts and data, the map, the versions, the privacy notice, the
// links to the author. Before the scene is loaded, no portrait is listed.
function showCredits() {
  card.hidden = false;
  const people = [...scenePeople].sort((one, two) => {
    // The year view has no person of the scene: PERSON_QID there is only the default, never first.
    if (!YEAR_VIEW && (one.qid === PERSON_QID || two.qid === PERSON_QID)) {
      return one.qid === PERSON_QID ? -1 : 1;
    }
    return one.name.localeCompare(two.name);
  });
  const portraits = people.map((person) => portraitCredit(person.qid, person.name, true)).filter((line) => line !== null);
  const mapLine = makeElement("p", "card-attribution credits-map", "Map: ");
  for (const [text, url, after] of MAP_CREDITS) {
    mapLine.append(makeLink("card-link", text, url), after);
  }
  cardBody.replaceChildren(
    makeElement("h2", "card-title", "Credits"),
    makeElement("h3", "credits-heading", "Portraits"),
    portraitsNote(portraits.length > 0),
    ...portraits,
    makeElement("h3", "credits-heading", "Texts and data"),
    cardAttribution(),
    makeElement("h3", "credits-heading", "Map"),
    mapLine,
    makeElement("h3", "credits-heading", "Versions"),
    versionsLine(),
    makeElement("h3", "credits-heading", "Privacy"),
    privacyLine(),
    makeElement("h3", "credits-heading", "Links"),
    authorLine(),
  );
}
document.getElementById("credits-open").addEventListener("click", showCredits);

function years(start, end) {
  const first = start.slice(0, YEAR_LENGTH);
  const last = end.slice(0, YEAR_LENGTH);
  return first === last ? first : `${first}-${last}`;
}

// One side of the card: the person, the years of the stay (and the level of the meeting, for a person met), and its
// sources. A text source shows its sentence and a
// link to the exact revision of the Wikipedia article (also the attribution of the quoted text, CC BY-SA); a Wikidata
// source shows its kind and years with a link to the person on Wikidata. The same sentence twice (a known duplicate
// of the dedupe, spec.md Open) is shown once. `placeName`: the place of the encounter, written when the stay has no
// place_text (a Wikidata stay has none). `qid`: the person of the side, for the credit of the portrait.
function cardSide(side, placeName, qid, level) {
  const section = makeElement("section", "card-side");
  // The face next to the name, ringed as on the map: the red of the track for the person of the scene (no level), the
  // colour of the level for a person met, dashed when plausible (style.css, .card-face-plausible).
  const color = level === undefined ? TRACK_COLOR : ENCOUNTER_COLORS[level];
  const face = faceElement(side.person.name, portraitIndex[qid], color);
  face.classList.add("card-face");
  if (level !== undefined) {
    face.classList.add(`card-face-${level}`);
  }
  // A real portrait opens enlarged (openPortrait); initials have nothing to enlarge.
  if (portraitIndex[qid] !== undefined) {
    makeZoomable(face, qid, side.person.name);
  }
  // The name opens the person's Wikipedia article in a new tab.
  const heading = makeElement("h3", "card-person");
  heading.append(face, articleLink("card-person-link", side.person.name, qid));
  section.append(heading);
  const credit = portraitCredit(qid);
  if (credit !== null) {
    section.append(credit);
  }
  const stayYears = years(side.stay.inner_start, side.stay.inner_end);
  const levelText = level === undefined ? "" : `, ${LEVEL_NAMES[level].toLowerCase()}`;
  section.append(makeElement("div", "card-years", `in ${side.stay.place_text ?? placeName} ${stayYears}${levelText}`));
  const seen = new Set();
  for (const source of side.sources) {
    const key = source.sentence ?? source.url + source.kind;
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    const entry = makeElement("div", "card-source");
    if (source.source === "text") {
      entry.append(makeElement("blockquote", "card-sentence", source.sentence));
    } else {
      entry.append(makeElement("div", "card-fact", `Wikidata: ${source.kind}, ${years(source.inner_start, source.inner_end)}`));
    }
    entry.append(makeLink("card-link", source.source === "text" ? "Wikipedia" : "Wikidata", source.url));
    section.append(entry);
  }
  return section;
}

// Under the place of every card: the level says both were there, never that they met (spec.md, Encounters). Not "no
// source says they met": sometimes one does (Mendelssohn "met ... Chopin for the first time", Paris 1831).
const NOT_PROOF_TEXT = "Same place, same years. The level says they could have met, not whether they did: read the "
  + "sources.";

// "A, B and C": the names in the title of the card.
const NAME_LIST_FORMAT = new Intl.ListFormat("en", { style: "long", type: "conjunction" });
// Most names written in the title of a card; past them the first ones stay and the rest is counted ("Giuseppe Verdi,
// Urbain Le Verrier, and 14 others"). Sixteen names filled the top of the card (Verdi in Paris 1867, 2026-12-19); every
// person keeps their own section under the title.
const MAX_TITLE_NAMES = 3;

// The title of a card: every name up to MAX_TITLE_NAMES, else the first ones and how many others.
function cardTitle(names) {
  if (names.length <= MAX_TITLE_NAMES) {
    return NAME_LIST_FORMAT.format(names);
  }
  const shown = names.slice(0, MAX_TITLE_NAMES - 1);
  return NAME_LIST_FORMAT.format([...shown, `${names.length - shown.length} others`]);
}

// Opens the card of the people met at one place at one moment: everyone on screen there, not only the face clicked
// (Verdi in Paris meets Chopin and Comte together). One encounter card per person met (GET /encounters, cached), merged:
// the title lists everybody, the person of the scene comes first, once per stay of theirs, then each person met with
// the level of the meeting. The side of the person of the scene is found by its stay (meeting.ownStay).
async function showCard(group) {
  card.hidden = false;
  cardBody.replaceChildren(makeElement("p", "card-loading", "Loading the sources..."));
  try {
    const cardsOfGroup = await Promise.all(group.map((meeting) => fetchCard(meeting.id)));
    const ownSides = new Map();
    const otherSides = [];
    cardsOfGroup.forEach((data, index) => {
      const meeting = group[index];
      const ownIsA = data.side_a.stay.stay_id === meeting.ownStay;
      const own = ownIsA ? data.side_a : data.side_b;
      ownSides.set(own.stay.stay_id, own);
      otherSides.push({ side: ownIsA ? data.side_b : data.side_a, level: meeting.level, qid: meeting.other });
    });
    const ownName = [...ownSides.values()][0].person.name;
    const names = [ownName, ...otherSides.map(({ side }) => side.person.name)];
    const title = makeElement("h2", "card-title", cardTitle(names));
    const placeName = cardsOfGroup[0].place.name;
    const where = makeElement("div", "card-where", placeName);
    const note = makeElement("p", "card-attribution", NOT_PROOF_TEXT);
    const sections = [
      ...[...ownSides.values()].map((side) => cardSide(side, placeName, PERSON_QID)),
      ...otherSides.map(({ side, level, qid }) => cardSide(side, placeName, qid, level)),
    ];
    cardBody.replaceChildren(title, where, note, ...sections, cardAttribution());
  } catch (error) {
    console.error("Card:", error);
    cardBody.replaceChildren(makeElement("p", "card-loading", "The sources could not be loaded (see the console)."));
  }
}
const PLAY_SYMBOL = "▶"; // ▶
const PAUSE_SYMBOL = "❚❚"; // ❚❚
const PERCENT = 100;
// A meeting "before" or "after" the clock must be at least this far from it, in years (about 9 hours): standing on a
// meeting, "next" goes to the following one, not to the same.
const STEP_EPSILON_YEARS = 0.001;

// Share of the life already run at `clock`, 0 to 1.
function share(plan, clock) {
  return (clock - plan.first) / (plan.last - plan.first);
}

// One tick per meeting that is ever on screen, at its first moment, in the colour of its level; the title tells who
// and when. A meeting never on screen gets no tick (counted in the console).
function drawTicks(plan, met) {
  for (const face of met) {
    if (face.moment === null) {
      continue;
    }
    const tick = document.createElement("div");
    tick.className = "tick";
    tick.style.left = `${share(plan, face.moment) * PERCENT}%`;
    tick.style.setProperty("--ring", ENCOUNTER_COLORS[face.meeting.level]);
    tick.title = `${face.name}, ${clockLabel(face.moment)}`;
    ticks.appendChild(tick);
  }
}

// The clock of the scene and its controls. The loop runs at every frame; the clock moves only while playing, not
// during the pause of a meeting and not while the mouse drags the track.
// The date and the city in the time bar ("1851" over "Paris"; "Milan to Paris" during a trip), and the ring on
// the city of the map. The ring source is updated only when the city changes, not at every frame.
// The source is looked up at every change, not kept: the light / dark switch (switchBaseMap) builds a new one. While
// the new style loads there is none: the city is kept as not drawn, and drawn at the next frame with the source there.
function cityTracker(plan, places, stopAnchors) {
  let lastHere = null;
  let lastLabel = null;
  let lastYear = null;
  return (clock) => {
    const { here, next } = legPlacesAt(plan, clock);
    const where = next === null ? places.get(here).name : `${places.get(here).name} to ${places.get(next).name}`;
    // At the end of the life the clock is the end of the last year (1856.0 for Gauss, dead 1855): shown as 1855.
    const year = clockLabel(Math.min(clock, plan.last - STEP_EPSILON_YEARS));
    clockDate.textContent = year;
    clockPlace.textContent = where;
    const ring = map.getSource("current-stop");
    if (here !== lastHere && ring !== undefined) {
      ring.setData(point(places.get(here), {}));
      lastHere = here;
    }
    // The current label shows the year too: written again when the place or the year changes, not at every frame.
    if (here !== lastLabel || year !== lastYear) {
      stopAnchors.setCurrent(here, year);
      lastLabel = here;
      lastYear = year;
    }
  };
}

function runClock(plan, places, marker, met, marks, stopAnchors) {
  const showCity = cityTracker(plan, places, stopAnchors);
  // journeys: play the whole life, trips included (the box "Journeys" of the time bar); off by default, the clock then
  // jumps from meeting to meeting.
  const state = { clock: plan.first, playing: true, dragging: false, pause: 0, journeys: journeysBox.checked };
  if (START_YEAR !== null) {
    // The clock is a fractional year: the year itself is its first day.
    state.clock = Math.min(plan.last, Math.max(plan.first, START_YEAR));
  }
  const moments = met.map((face) => face.moment).filter((moment) => moment !== null).sort((one, two) => one - two);
  let previous = null;
  // True while a trip is in progress: its start is the moment the camera checks the destination.
  let onTrip = false;

  // A click on a face met stops the clock and opens the card of everyone met on screen at that place (seat order).
  for (const face of met) {
    face.element.addEventListener("click", () => {
      setPlaying(false);
      const here = met.filter((one) => one.shown && one.meeting.place === face.meeting.place);
      showCard(here.map((one) => one.meeting));
    });
  }

  function setPlaying(playing) {
    state.playing = playing;
    playButton.textContent = playing ? PAUSE_SYMBOL : PLAY_SYMBOL;
  }

  // Jump to a clock value (drag, ticks, buttons). The pause of a meeting is for playing, not for jumps.
  function jump(clock) {
    state.clock = Math.min(plan.last, Math.max(plan.first, clock));
    state.pause = 0;
  }

  // After a jump the person may be off screen: the camera goes to it (keepOnScreen, zoom of the user kept).
  function followPerson() {
    keepOnScreen([positionAt(plan, places, state.clock)], CAMERA_JUMP_SECONDS);
  }

  function clockAtPointer(event) {
    const box = track.getBoundingClientRect();
    const fraction = Math.min(1, Math.max(0, (event.clientX - box.left) / box.width));
    return plan.first + fraction * (plan.last - plan.first);
  }

  // Drag: pointer events with capture, so the drag goes on when the mouse leaves the track.
  track.addEventListener("pointerdown", (event) => {
    state.dragging = true;
    track.setPointerCapture(event.pointerId);
    jump(clockAtPointer(event));
  });
  track.addEventListener("pointermove", (event) => {
    if (state.dragging) {
      jump(clockAtPointer(event));
    }
  });
  // The camera waits for the end of the drag: following every move would make the map shake.
  const stopDragging = () => {
    if (state.dragging) {
      state.dragging = false;
      followPerson();
    }
  };
  track.addEventListener("pointerup", stopDragging);
  track.addEventListener("pointercancel", stopDragging);

  playButton.addEventListener("click", () => {
    // At the end, play starts the life again.
    if (!state.playing && state.clock >= plan.last) {
      jump(plan.first);
      followPerson();
    }
    setPlaying(!state.playing);
  });
  previousButton.addEventListener("click", () => {
    const before = moments.filter((moment) => moment < state.clock - STEP_EPSILON_YEARS);
    jump(before.length > 0 ? before[before.length - 1] : plan.first);
    followPerson();
  });
  nextButton.addEventListener("click", () => {
    const after = moments.find((moment) => moment > state.clock + STEP_EPSILON_YEARS);
    if (after !== undefined) {
      jump(after);
      followPerson();
    }
  });
  previousButton.disabled = false;
  nextButton.disabled = false;
  playButton.disabled = false;
  // Paused while the introduction is open (first visit): it plays when the introduction is closed.
  setPlaying(!introOpen());

  // The year field moves the clock of this scene (kept inside the life).
  playClock = setPlaying;
  clockIsPlaying = () => state.playing;
  journeysBox.addEventListener("change", () => {
    state.journeys = journeysBox.checked;
  });
  journeysBox.disabled = false;
  showJourneys = () => {
    journeysBox.checked = true;
    state.journeys = true;
  };
  jumpToClock = (clock) => {
    jump(clock);
    followPerson();
  };
  scenePlaceAndYear = () => ({ place: legPlacesAt(plan, state.clock).here, year: Math.floor(Math.min(state.clock, plan.last - STEP_EPSILON_YEARS)) });

  // The clock after `seconds` of play. A trip runs (the movement is the show); at a stop the clock jumps at once to the
  // next meeting or to the departure, whichever comes first (the end of the life at the last stop): the years with
  // nothing new are skipped. The meeting that appears then stops the clock for its pause.
  function nextClock(clock, seconds) {
    const leave = leaveAt(plan, clock);
    if (leave === null) {
      return clock + seconds * speedAt(plan, clock);
    }
    const meeting = moments.find((moment) => moment > clock + STEP_EPSILON_YEARS);
    return Math.min(leave, meeting ?? Infinity, plan.last);
  }

  // Without the journeys: straight to the next meeting (its first moment on screen), the camera follows; after the last
  // meeting, the end of the life. The face that appears stops the clock for its pause, then the next jump.
  function jumpToNextMeeting() {
    const after = moments.find((moment) => moment > state.clock + STEP_EPSILON_YEARS);
    jump(after ?? plan.last);
    followPerson();
  }

  function frame(now) {
    if (previous !== null) {
      const seconds = Math.min(MAX_FRAME_SECONDS, (now - previous) / MILLISECONDS_PER_SECOND);
      if (state.pause > 0) {
        state.pause = Math.max(0, state.pause - seconds);
      } else if (state.playing && !state.dragging) {
        if (state.journeys) {
          state.clock = Math.min(plan.last, nextClock(state.clock, seconds));
        } else {
          jumpToNextMeeting();
        }
        if (state.clock >= plan.last) {
          setPlaying(false);
        }
      }
    }
    previous = now;
    marker.setLngLat(positionAt(plan, places, state.clock));
    // A trip starts: if the destination (or the bend of the arc) is off screen, the camera frames the trip, moving in
    // step with the person. Not while dragging: the camera waits for the release (stopDragging).
    const trip = tripPointsAt(plan, places, state.clock);
    if (trip !== null && !onTrip && !state.dragging) {
      keepOnScreen(trip, TRIP_SECONDS);
    }
    onTrip = trip !== null;
    // Birth and death marks: on screen once the clock has reached them (the birth from the start).
    for (const mark of marks) {
      mark.element.hidden = state.clock < mark.moment;
    }
    showCity(state.clock);
    clockFill.style.transform = `scaleX(${share(plan, state.clock)})`;
    thumb.style.left = `${share(plan, state.clock) * PERCENT}%`;
    let changed = false;
    for (const face of met) {
      const visible = meetingVisible(plan, face.meeting, state.clock);
      if (visible !== face.shown) {
        face.element.classList.toggle("figure-shown", visible);
        face.leaderAnchor.classList.toggle("figure-shown", visible);
        face.shown = visible;
        changed = true;
        // A person appearing while the life plays stops the clock; two in the same frame give one pause.
        if (visible && state.playing && !state.dragging) {
          state.pause = MEETING_PAUSE_SECONDS;
        }
      }
    }
    if (changed) {
      placeSeats(met);
      keepSeatsOnScreen(met);
    }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}

// Birth and death of the person on the map: "* 1813" at the birth place, "† 1901" at the death place,
// shown once the clock reaches them. The scene has no kind on its stays (`kind` lives only in the sources), so they are
// found by their dates: the narrowest stay starting in the birth year, and the narrowest stay ending in the last year
// of the life (birth_year and last_year of the person). None found: no mark.
// A mark stands above the LABEL that shows its place, not on the place itself: when the place is in a group ("Milan +7"
// with Le Roncole inside, Verdi at Europe scale) the mark at Le Roncole fell on the text of "Milan +7". It moves with
// every grouping (stopAnchors, from stopLabels); its tooltip keeps the real place. Two marks above the same label (born
// and dead in one group) go on two lines, the second one higher (style.css, .life-mark-stacked).
const BIRTH_SIGN = "*";
const DEATH_SIGN = "\u2020"; // "†"

function yearOfIso(iso) {
  return Number(iso.slice(0, YEAR_LENGTH));
}

// The stay with the shortest inner interval (a day before a year); on a tie the earliest, or the latest with `later`.
function narrowest(stays, later) {
  const width = (stay) => endYearOf(stay.inner_end) - yearOf(stay.inner_start);
  const start = (stay) => yearOf(stay.inner_start);
  const direction = later ? -1 : 1;
  return [...stays].sort((one, two) => width(one) - width(two) || direction * (start(one) - start(two)))[0];
}

function lifeMarks(stays, person, places, stopAnchors) {
  const dated = stays.filter((stay) => stay.inner_start && stay.inner_end);
  const birth = narrowest(dated.filter((stay) => yearOfIso(stay.inner_start) === person.birth_year), false);
  const death = narrowest(dated.filter((stay) => yearOfIso(stay.inner_end) === person.last_year), true);
  const marks = [];
  for (const [stay, sign, moment, kind] of [
    [birth, BIRTH_SIGN, birth && yearOf(birth.inner_start), "birth"],
    [death, DEATH_SIGN, death && yearOf(death.inner_start), "death"],
  ]) {
    if (stay === undefined) {
      continue;
    }
    const place = places.get(stay.place);
    // A zero-size anchor on the point; the text sits right of it, above the stop label (style.css).
    const element = makeElement("div", "life-mark");
    const label = `${sign} ${clockLabel(moment)}`;
    const text = makeElement("span", `life-mark-text life-mark-${kind}`, label);
    text.title = `${kind === "birth" ? "Born" : "Died"} in ${place.name}`;
    element.append(text);
    element.hidden = true;
    const marker = new Marker({ element }).setLngLat([place.lon, place.lat]).addTo(map);
    marks.push({ element, moment, marker, place: stay.place });
  }

  // Each mark above the label that shows its place now; the birth first, so a death above the same label is stacked.
  function anchorMarks() {
    const used = new Set();
    for (const mark of marks) {
      const anchor = stopAnchors.shownFor(mark.place) ?? places.get(mark.place);
      mark.marker.setLngLat([anchor.lon, anchor.lat]);
      mark.element.classList.toggle("life-mark-stacked", used.has(anchor.qid));
      used.add(anchor.qid);
    }
  }
  anchorMarks();
  stopAnchors.onArrange(anchorMarks);
  return marks;
}

// Years the person spent at each place (inner intervals of its stays): the longer stay keeps its label on top when
// two stops share one.
function yearsPerPlace(stays) {
  const years = new Map();
  for (const stay of stays) {
    const length = endYearOf(stay.inner_end) - yearOf(stay.inner_start);
    years.set(stay.place, (years.get(stay.place) ?? 0) + length);
  }
  return years;
}

// The text of a stop label: the first name and how many more ("Milan +5", the names in the tooltip), or, open, every
// name of its group one per line. A label alone is never open. The current label (label.year set, by markCurrent of
// stopLabels) shows the year of the clock on a line of its own under the names, smaller (style.css,
// .stop-label-year): on the same line the label grew past LABEL_MERGE_PIXELS and ran under the next city.
function showStopLabel(label) {
  const more = label.names.length - 1;
  const open = label.open && more > 0;
  const names = open
    ? label.names.join(OPEN_LABEL_SEPARATOR)
    : label.names[0] + (more > 0 ? `${MORE_NAMES_PREFIX}${more}` : "");
  const year = label.year === null ? [] : [makeElement("span", "stop-label-year", label.year)];
  label.text.replaceChildren(names, ...year);
  label.text.title = more > 0 && !open ? label.names.join(LABEL_SEPARATOR) : "";
  label.text.classList.toggle("stop-label-shared", more > 0);
  label.text.classList.toggle("stop-label-open", open);
}

// One name label per stop of the track (an HTML Marker, styled in style.css: no map fonts needed). Stops close on
// screen are grouped: the place with the most years gives the label ("Milan +5", the names in the tooltip); the other
// labels of the group are hidden. Greedy, from the most years down, at every zoom. A tap on a shared label opens its
// names (showStopLabel); a zoom that regroups keeps it open if it is still shared.
// Returns {shownFor, onArrange}: shownFor(qid) is the place whose label shows that place now (itself, or the place of
// the label of its group); onArrange(listener) calls the listener after every grouping (the life marks follow it).
function stopLabels(plan, places, stays) {
  const years = yearsPerPlace(stays);
  const qids = [...new Set(plan.arrivals.map((arrival) => arrival.place))]
    .sort((one, two) => (years.get(two) ?? 0) - (years.get(one) ?? 0));
  const labels = qids.map((qidOfPlace) => {
    const place = places.get(qidOfPlace);
    // A zero-size anchor on the point; the text is placed right of it by style.css.
    const element = makeElement("div", "stop-label");
    const text = makeElement("span", "stop-label-text");
    element.append(text);
    new Marker({ element }).setLngLat([place.lon, place.lat]).addTo(map);
    const label = { place, element, text, names: [place.name], open: false, year: null };
    text.addEventListener("click", () => {
      if (label.names.length > 1) {
        label.open = !label.open;
        showStopLabel(label);
      }
    });
    return label;
  });

  // QID of a place -> the place whose label shows it now; filled at every grouping.
  const shownFor = new Map();
  const listeners = [];
  // The place where the person is now and the year of the clock (setCurrent): its label, or the label of its group, is
  // marked and shows the year.
  let currentQid = null;
  let currentYear = null;

  function markCurrent() {
    const shown = currentQid === null ? undefined : shownFor.get(currentQid);
    for (const label of labels) {
      const current = shown !== undefined && label.place.qid === shown.qid;
      label.element.classList.toggle(CURRENT_LABEL_CLASS, current);
      label.year = current ? currentYear : null;
      // A hidden label (inside a group) is written again when it heads a group.
      if (!label.element.hidden) {
        showStopLabel(label);
      }
    }
  }

  function arrange() {
    const groups = [];
    for (const label of labels) {
      const point = map.project([label.place.lon, label.place.lat]);
      const group = groups.find((one) => Math.hypot(one.point.x - point.x, one.point.y - point.y) < LABEL_MERGE_PIXELS);
      if (group) {
        group.names.push(label.place.name);
        label.element.hidden = true;
        label.open = false;
        shownFor.set(label.place.qid, group.label.place);
      } else {
        groups.push({ point, names: [label.place.name], label });
        label.element.hidden = false;
        shownFor.set(label.place.qid, label.place);
      }
    }
    for (const group of groups) {
      group.label.names = group.names;
      showStopLabel(group.label);
    }
    markCurrent();
    for (const listener of listeners) {
      listener();
    }
  }
  arrange();
  map.on("zoom", arrange);
  return {
    shownFor: (qidOfPlace) => shownFor.get(qidOfPlace),
    onArrange: (listener) => listeners.push(listener),
    setCurrent: (qidOfPlace, year) => {
      currentQid = qidOfPlace;
      currentYear = year;
      markCurrent();
    },
  };
}

function drawPersonScene(scene, qid, portraits) {
  const places = new Map(scene.places.map((place) => [place.qid, place]));
  scenePeople = scene.people;
  // The meetings order the stops that start together (schedule): the stop of a meeting comes in its window.
  const plan = schedule(scene.stays.filter((stay) => stay.person === qid), meetings(scene, qid));
  const track = trackFeatures(plan, places);

  map.addSource("track-stops", { type: "geojson", data: track.stops });
  map.addLayer({
    id: "track-stops", type: "circle", source: "track-stops",
    paint: { "circle-radius": TRACK_STOP_RADIUS, "circle-color": TRACK_COLOR },
  });
  // The ring on the current city starts on the first stop; cityTracker moves it.
  map.addSource("current-stop", { type: "geojson", data: point(places.get(plan.arrivals[0].place), {}) });
  map.addLayer({
    id: "current-stop", type: "circle", source: "current-stop",
    paint: {
      "circle-radius": CURRENT_STOP_RADIUS,
      "circle-color": "rgba(0, 0, 0, 0)",
      "circle-stroke-width": CURRENT_STOP_RING_WIDTH,
      "circle-stroke-color": TRACK_COLOR,
    },
  });
  // The stop names first, then the faces met, the person last: a Marker added later sits on top.
  const stopAnchors = stopLabels(plan, places, scene.stays.filter((stay) => stay.person === qid));
  const person = scene.people.find((one) => one.qid === qid);
  const marks = lifeMarks(scene.stays.filter((stay) => stay.person === qid), person, places, stopAnchors);
  const met = meetingMarkers(scene, qid, plan, places, portraits);
  seatedFaces = met;
  document.title = `${person.name}${TITLE_SEPARATOR}${SITE_NAME}`;
  showSearchedPerson(person.name);
  const own = figureElement(person, portraits[qid], TRACK_COLOR);
  own.classList.add("figure-main");
  // A click on the face of the person of the scene opens the portrait with the link to the article (makeCentreFace):
  // with no encounter on screen there is no card, and so no other way to the article.
  makeCentreFace(own, qid, person.name);
  const marker = new Marker({ element: own })
    .setLngLat(positionAt(plan, places, plan.first))
    .addTo(map);

  map.fitBounds(sceneBounds(places), { padding: panelPadding(FIT_PADDING) });
  console.log(`${qid}: ${track.stops.features.length} places on the track, ${scene.encounters.length} encounters`);
  console.log(`${qid}: ${plan.arrivals.length} arrivals, clock ${plan.first.toFixed(2)} to ${plan.last.toFixed(2)}`);
  console.log(`${qid}: portrait ${portraits[qid] ? portraits[qid].file : "none, initials"}`);
  // A meeting never on screen: its window falls while the schedule has the person elsewhere (a tour, see schedule).
  const onScreen = met.filter((face) => face.moment !== null).length;
  console.log(`${qid}: meetings on screen ${onScreen} of ${met.length}`);
  drawTicks(plan, met);
  runClock(plan, places, marker, met, marks, stopAnchors);
  // Empty for the eye too: encounters that never come on screen (a window that falls while the schedule has the
  // person elsewhere) leave the same map with no face and no tick.
  if (scene.encounters.length === 0 || onScreen === 0) {
    showEmptyNotice(person, scene.encounters.length);
  }
}

// Hides every layer of the base map that is not in TIMELESS_LAYERS. Must run before our own layers are added.
function hideModernLayers() {
  for (const layer of map.getStyle().layers) {
    if (!TIMELESS_LAYERS.includes(layer.id)) {
      map.setLayoutProperty(layer.id, "visibility", "none");
    }
  }
}

// The colours of STYLE_COLOR_OVERRIDES on the first style of the map; a swapped style gets them in keepOwnLayers.
function applyColorOverrides(styleName) {
  for (const [layerId, paint] of Object.entries(STYLE_COLOR_OVERRIDES[styleName] ?? {})) {
    if (map.getLayer(layerId) !== undefined) {
      for (const [property, value] of Object.entries(paint)) {
        map.setPaintProperty(layerId, property, value);
      }
    }
  }
}

// --- Search ---------------------------------------------------------------------------------------------------------

const searchInput = document.getElementById("search-input");
const searchResults = document.getElementById("search-results");
const searchToggle = document.getElementById("search-toggle");
const searchYear = document.getElementById("search-year");
// The name of the person of the scene: the field shows it when nothing is being typed.
let searchedName = "";
// Moves the clock of the scene: set by runClock when the scene is there, null before.
let jumpToClock = null;
// Where the person of the scene is and the year of the clock ({place, year}): set by runClock, null before. Read by
// the view flag, so the year view opens on them.
let scenePlaceAndYear = null;
// Plays (true) or pauses (false) the clock of the scene: set by runClock, null before. Used by the notice.
let playClock = null;
// True while the clock plays: set by runClock, null before. Used to resume after the question of askToOpen.
let clockIsPlaying = null;
// Turns the journeys on (the box and the clock): set by runClock, null before. Used by the notice of an empty scene.
let showJourneys = null;
// The box "Journeys" of the time bar: off by default, the clock jumps from meeting to meeting.
const journeysBox = document.getElementById("journeys");

function showSearchedPerson(name) {
  searchedName = name;
  if (document.activeElement !== searchInput) {
    searchInput.value = name;
  }
  showSearchLabel();
}

// Every person and place with at least one encounter (src/api/entries.py), asked once when the page opens.
async function fetchEntries() {
  const response = await apiFetch(`/entries`);
  if (!response.ok) {
    throw new Error(`API ${response.status}: ${await response.text()}`);
  }
  return response.json();
}

// Lower case without accents: "ther" finds "Thérèse" (NFD splits a letter from its accent, \p{M} drops the accent).
function fold(text) {
  return text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
}

// Encounters of a person at the levels shown (the counts per level of /entries; a missing count is 0).
function encounterCount(person) {
  return LEVELS.reduce((total, level) => total + (person[level] ?? 0), 0);
}

// The people whose name holds the query (an empty query holds every name), with at least one encounter at the levels
// shown (an empty scene is no entry: with "Documented" Verdi is not listed) and, with a year chosen, an encounter in
// that year (yearPeople); those with a word starting with the query first ("ver" -> Verdi before Severini), then by
// name (the API order). With an area chosen, only the people of that area.
function searchPeople(people, query) {
  const wordStart = (person) => person.words.some((word) => word.startsWith(query));
  const ofTheYear = (person) => yearPeople === null || yearPeople.has(person.qid);
  const ofTheArea = (person) => chosenArea === null || person.area === chosenArea;
  const found = people.filter(
    (person) => person.folded.includes(query) && encounterCount(person) > 0 && ofTheYear(person) && ofTheArea(person),
  );
  return [...found.filter(wordStart), ...found.filter((person) => !wordStart(person))];
}

// The field and its list: typing filters, arrows move, Enter or a click opens the person, Escape gives the field back.
// Opening a person loads the page again with ?person=<QID> (the other parameters kept, ?year only if chosen by hand):
// the scene is built once per page, and the address can be shared or bookmarked, the back button goes to the person
// before.
// The year (setupYears) filters the list: refreshSearch builds it again.
function setupSearch(entries) {
  const people = entries.people.map((person) => {
    const folded = fold(person.name);
    return { ...person, folded, words: folded.split(/\s+/) };
  });
  let shown = [];
  let active = 0;
  // The rows on screen, one per person of `shown`: the arrows move the class "active" between two of them, the list is
  // not built again.
  let rows = [];

  function close() {
    searchResults.hidden = true;
    shown = [];
    rows = [];
  }

  function open(person) {
    close();
    if (person.qid === PERSON_QID) {
      searchInput.value = searchedName;
      searchInput.blur();
      return;
    }
    const address = new URL(window.location.href);
    address.searchParams.set("person", person.qid);
    if (chosenYear === null) {
      // The year of the address was for the person before: Verdi in 1956 would open at the end of his life.
      address.searchParams.delete("year");
    }
    window.location.assign(address);
  }

  // The list again for what is in the name field (after a change of the name or of the year). Like a combo box: an empty
  // field, or the name of the scene still untouched, lists EVERY person (scrolling, the person of the scene active);
  // typing filters.
  function refresh() {
    if (document.activeElement !== searchInput) {
      close();
      return;
    }
    const value = searchInput.value.trim();
    const listAll = value.length === 0 || value === searchedName;
    shown = searchPeople(people, listAll ? "" : fold(value));
    const current = shown.findIndex((person) => person.qid === PERSON_QID);
    active = listAll && current >= 0 ? current : 0;
    render();
  }

  function render() {
    rows = shown.map((person, index) => {
      const item = makeElement("li", "search-result");
      item.classList.toggle("active", index === active);
      item.append(makeElement("span", "search-name", person.name));
      item.append(makeElement("span", "search-years", `${person.birth_year}-${person.last_year}`));
      // mousedown, not click: a click comes after the blur of the field, which closes the list.
      item.addEventListener("mousedown", (event) => {
        event.preventDefault();
        open(person);
      });
      return item;
    });
    const empty = yearPeopleMessage ?? nobodyFoundText();
    searchResults.replaceChildren(...(rows.length > 0 ? rows : [makeElement("li", "search-empty", empty)]));
    searchResults.hidden = false;
    rows[active]?.scrollIntoView({ block: "nearest" });
  }

  // Moves the highlight to another row, kept visible in the scrolling list.
  function setActive(index) {
    rows[active]?.classList.remove("active");
    active = index;
    rows[active].classList.add("active");
    rows[active].scrollIntoView({ block: "nearest" });
  }

  searchInput.addEventListener("input", refresh);
  searchInput.addEventListener("keydown", (event) => {
    if (event.key === "ArrowDown" && shown.length > 0) {
      setActive((active + 1) % shown.length);
      event.preventDefault();
    } else if (event.key === "ArrowUp" && shown.length > 0) {
      setActive((active - 1 + shown.length) % shown.length);
      event.preventDefault();
    } else if (event.key === "Enter" && shown.length > 0) {
      open(shown[active]);
    } else if (event.key === "Escape") {
      searchInput.blur();
    }
  });
  // On focus the whole name is selected (typing replaces it) and the whole list opens. On blur the field shows the
  // person of the scene again.
  searchInput.addEventListener("focus", () => {
    searchInput.select();
    refresh();
  });
  // The arrow of the combo: opens the whole list (focus), or closes it when open. mousedown, not click: the click
  // would come after the blur of the field.
  searchToggle.addEventListener("mousedown", (event) => {
    event.preventDefault();
    if (document.activeElement === searchInput) {
      searchInput.blur();
    } else {
      searchInput.focus();
    }
  });
  searchInput.addEventListener("blur", () => {
    close();
    searchInput.value = searchedName;
  });
  refreshSearch = refresh;
  if (YEAR_VIEW) {
    // The filter on one person of the year comes in the next step: for now the year view shows everybody.
    searchInput.placeholder = "All the people";
    return;
  }
  searchInput.placeholder = "Search a person";
  searchInput.disabled = false;
  searchToggle.disabled = false;
  areaOfScenePerson(people);
  showAreaCounts(people);
  searchArea.disabled = false;
}

// --- Area -----------------------------------------------------------------------------------------------------------

const searchArea = document.getElementById("search-area");
// The area chosen, or null for every person: read by searchPeople. ?area=all gives null; an area not in AREA_LABELS,
// or no ?area, gives null until /entries is there, then the area of the person of the scene (areaOfScenePerson).
let chosenArea = !YEAR_VIEW && Object.hasOwn(AREA_LABELS, askedArea) ? askedArea : null;
// True when the address names no area (nor "all"): the select follows the person of the scene.
const AREA_FOLLOWS_PERSON = !YEAR_VIEW && chosenArea === null && askedArea !== ALL_AREAS_PARAMETER;

// With AREA_FOLLOWS_PERSON, the area of the person of the scene from /entries (null if not listed): chosenArea and the
// select take it. Called by setupSearch, before the counts.
function areaOfScenePerson(people) {
  if (!AREA_FOLLOWS_PERSON) {
    return;
  }
  const area = people.find((person) => person.qid === PERSON_QID)?.area;
  chosenArea = Object.hasOwn(AREA_LABELS, area ?? "") ? area : null;
  searchArea.value = chosenArea ?? ALL_AREAS;
}

// "Nobody found", "Nobody found in Music", "Nobody found in Music in 1831": the empty person list says its filters.
function nobodyFoundText() {
  const area = chosenArea === null ? "" : ` in ${AREA_LABELS[chosenArea]}`;
  const year = chosenYear === null ? "" : ` in ${chosenYear}`;
  return `${NOBODY_FOUND}${area}${year}`;
}

// An area chosen (null: all): the address (?area, "all" for null, no reload), then the person field takes the focus, so the list of
// the people of that area opens at once (as chooseYear).
function chooseArea(area) {
  chosenArea = area;
  const address = new URL(window.location.href);
  address.searchParams.set(AREA_PARAMETER, area ?? ALL_AREAS_PARAMETER);
  window.history.replaceState(null, "", address);
  if (!searchInput.disabled) {
    searchInput.focus();
    refreshSearch?.();
  }
}

// The options of the select by value, so the counts can be written into them (showAreaCounts).
const areaOptions = new Map();
// The counts in the options: "Music (112)", "All (1,268)".
const COUNT_FORMAT = new Intl.NumberFormat("en");

function areaLabel(value) {
  return value === ALL_AREAS ? ALL_AREAS_LABEL : AREA_LABELS[value];
}

// The people of each area that the list can show: at least one encounter at the levels shown, every year (the year
// filter does not change the counts). "All" counts the whole list. Called by setupSearch, once /entries is there.
function showAreaCounts(people) {
  const listed = people.filter((person) => encounterCount(person) > 0);
  for (const [value, option] of areaOptions) {
    const count = value === ALL_AREAS ? listed.length : listed.filter((person) => person.area === value).length;
    option.textContent = `${areaLabel(value)} (${COUNT_FORMAT.format(count)})`;
  }
}

// The select before the name field: "All", then the areas. Hidden in the year view (it has no person list to filter);
// enabled by setupSearch with the person list.
function setupAreas() {
  if (YEAR_VIEW) {
    searchArea.hidden = true;
    return;
  }
  const options = [ALL_AREAS, ...Object.keys(AREA_LABELS)].map((value) => {
    const option = makeElement("option", "", areaLabel(value));
    option.value = value;
    areaOptions.set(value, option);
    return option;
  });
  searchArea.replaceChildren(...options);
  searchArea.value = chosenArea ?? ALL_AREAS;
  searchArea.addEventListener("change", () => {
    chooseArea(searchArea.value === ALL_AREAS ? null : searchArea.value);
  });
}
setupAreas();

// --- Year -----------------------------------------------------------------------------------------------------------

const yearResults = document.getElementById("year-results");
const yearToggle = document.getElementById("year-toggle");
const NOBODY_FOUND = "Nobody found";
// The first row of the year list once a year is chosen: back to every person.
const ALL_YEARS = { year: null, count: null };
const ALL_YEARS_LABEL = "All years";
// The year chosen, or null: the year field shows it when nothing is being typed. In the person view the year of the
// address is not a choice: from the year view or an example it hid almost everybody from the search (2026-12-28,
// Chanel 1956: "verdi" found nobody).
let chosenYear = YEAR_VIEW ? START_YEAR : null;
// The QIDs of the people with an encounter in the year chosen, or null with no year (or while they load): the person
// list keeps only them (searchPeople).
let yearPeople = null;
// The message of the person list while the people of the year load, or when they could not be loaded; else null.
let yearPeopleMessage = null;
// Builds the person list again: set by setupSearch, null before /entries.
let refreshSearch = null;
// Counts the requests for the people of a year: an answer that is not the latest is dropped (years chosen quickly).
let yearRequest = 0;

// Years with encounters (src/api/years.py): {years: [{year, documented, plausible}, ...]}, asked once.
async function fetchYears() {
  const response = await apiFetch(`/years`);
  if (!response.ok) {
    throw new Error(`API ${response.status}: ${await response.text()}`);
  }
  return response.json();
}

// The QIDs of the people with an encounter active in `year`, at the levels shown: the people of the year scene
// (GET /scene?year=, src/api/scene.py), the year alone (no window).
async function fetchYearPeople(year) {
  const parameters = new URLSearchParams({ year });
  for (const level of LEVELS) {
    parameters.append("level", level);
  }
  const response = await apiFetch(`/scene?${parameters}`);
  if (!response.ok) {
    throw new Error(`API ${response.status}: ${await response.text()}`);
  }
  const scene = await response.json();
  return new Set(scene.people.map((person) => person.qid));
}

// Loads the people of `year` (null: no filter) into yearPeople, then builds the person list again.
async function filterByYear(year) {
  yearRequest += 1;
  const request = yearRequest;
  yearPeople = null;
  yearPeopleMessage = null;
  if (year !== null) {
    // While loading: an empty list with a message, never the whole list (it would read as the people of that year).
    yearPeople = new Set();
    yearPeopleMessage = `Loading the people of ${year}...`;
    refreshSearch?.();
    try {
      const people = await fetchYearPeople(year);
      if (request !== yearRequest) {
        return;
      }
      yearPeople = people;
      yearPeopleMessage = null;
    } catch (error) {
      if (request !== yearRequest) {
        return;
      }
      console.error("People of the year:", error);
      // An empty filter with a message: the whole list would read as "everybody had an encounter that year".
      yearPeople = new Set();
      yearPeopleMessage = `The people of ${year} could not be loaded`;
    }
  }
  refreshSearch?.();
}

// A year chosen (null: all years): the field, the address (?year, no reload), the clock of the scene, the filter of the
// person list. Then the person field takes the focus, so the list of the people of that year opens at once.
function chooseYear(year) {
  chosenYear = year;
  searchYear.value = year ?? "";
  showSearchLabel();
  const address = new URL(window.location.href);
  address.searchParams.delete("year");
  // An old address may still carry a month (before the year view): it goes with the first change.
  address.searchParams.delete("month");
  if (year !== null) {
    address.searchParams.set("year", year);
    if (jumpToClock !== null) {
      // The clock is a fractional year: the year itself is its first day.
      jumpToClock(year);
    }
  }
  window.history.replaceState(null, "", address);
  if (YEAR_VIEW) {
    // The year view: the picture of the year, no clock and no person list to open (yet). Before the map is there the
    // year is only kept: startYearView draws it.
    if (year !== null && styleLoaded) {
      showYear(year);
    }
    return;
  }
  // The filter first (its loading state is set at once), then the focus, which opens the person list.
  filterByYear(year);
  if (!searchInput.disabled) {
    searchInput.focus();
  }
}

// "1 encounter", "6 encounters": encounters active in that year (one encounter counts in every year it lasts).
function encountersText(count) {
  return `${count} ${count === 1 ? "encounter" : "encounters"}`;
}

// The year combo: the years with at least one encounter at the levels shown, each with its count. The arrow or the
// field opens the list; typing keeps the years starting with what is typed ("18" -> the 1800s); arrows + Enter or a
// click choose. Enter on a typed year with no row (no encounter that year) takes it anyway: the person list then says
// nobody was found. Escape or leaving the field gives back the year chosen.
function setupYears(data) {
  const years = data.years
    .map((entry) => ({ year: entry.year, count: LEVELS.reduce((total, level) => total + (entry[level] ?? 0), 0) }))
    .filter((entry) => entry.count > 0);
  let shown = [];
  let active = 0;
  let rows = [];

  function close() {
    yearResults.hidden = true;
    shown = [];
    rows = [];
  }

  function pick(entry) {
    close();
    chooseYear(entry.year);
  }

  function refresh() {
    if (document.activeElement !== searchYear) {
      close();
      return;
    }
    const value = searchYear.value.trim();
    const listAll = value.length === 0 || value === String(chosenYear);
    const found = listAll ? years : years.filter((entry) => String(entry.year).startsWith(value));
    // "All years" only in the person view: the year view always shows one year.
    shown = listAll && chosenYear !== null && !YEAR_VIEW ? [ALL_YEARS, ...found] : found;
    const current = shown.findIndex((entry) => entry.year === chosenYear);
    active = listAll && current >= 0 ? current : 0;
    render();
  }

  function render() {
    rows = shown.map((entry, index) => {
      const item = makeElement("li", "search-result");
      item.classList.toggle("active", index === active);
      item.append(makeElement("span", "search-name", entry.year === null ? ALL_YEARS_LABEL : String(entry.year)));
      if (entry.count !== null) {
        item.append(makeElement("span", "search-years", encountersText(entry.count)));
      }
      // mousedown, not click: a click comes after the blur of the field, which closes the list.
      item.addEventListener("mousedown", (event) => {
        event.preventDefault();
        pick(entry);
      });
      return item;
    });
    yearResults.replaceChildren(...(rows.length > 0 ? rows : [makeElement("li", "search-empty", "No encounters")]));
    yearResults.hidden = false;
    rows[active]?.scrollIntoView({ block: "nearest" });
  }

  function setActive(index) {
    rows[active]?.classList.remove("active");
    active = index;
    rows[active].classList.add("active");
    rows[active].scrollIntoView({ block: "nearest" });
  }

  searchYear.addEventListener("input", refresh);
  searchYear.addEventListener("keydown", (event) => {
    if (event.key === "ArrowDown" && shown.length > 0) {
      setActive((active + 1) % shown.length);
      event.preventDefault();
    } else if (event.key === "ArrowUp" && shown.length > 0) {
      setActive((active - 1 + shown.length) % shown.length);
      event.preventDefault();
    } else if (event.key === "Enter") {
      const value = searchYear.value.trim();
      if (shown.length > 0) {
        pick(shown[active]);
      } else if (YEAR_PATTERN.test(value)) {
        pick({ year: Number(value) });
      }
    } else if (event.key === "Escape") {
      searchYear.blur();
    }
  });
  searchYear.addEventListener("focus", () => {
    searchYear.select();
    refresh();
  });
  searchYear.addEventListener("blur", () => {
    close();
    searchYear.value = chosenYear ?? "";
  });
  yearToggle.addEventListener("mousedown", (event) => {
    event.preventDefault();
    if (document.activeElement === searchYear) {
      searchYear.blur();
    } else {
      searchYear.focus();
    }
  });
  searchYear.value = chosenYear ?? "";
  searchYear.disabled = false;
  yearToggle.disabled = false;
}

// --- Folded search --------------------------------------------------------------------------------------------------

// On a phone either way up (style.css, Folded search) the search folds into one button with the name of the scene
// (the year in the year view), so the map gets the room of its rows. A tap opens it with the focus in the field, so
// its list opens at once; a touch anywhere outside it, or Escape, folds it again. On a wider screen the class changes
// nothing.
// After the Year section on purpose: the label reads chosenYear, declared there.
const searchPanel = document.getElementById("search");
const searchOpen = document.getElementById("search-open");
const SEARCH_FOLDED_CLASS = "search-folded";
const SEARCH_OPEN_ARROW = " ▾"; // " ▾", the arrow of the combos
// The label before the scene is there (or with nothing chosen yet).
const SEARCH_EMPTY_LABEL = "Search";

function searchLabel() {
  if (YEAR_VIEW) {
    return chosenYear === null ? SEARCH_EMPTY_LABEL : String(chosenYear);
  }
  return searchedName || SEARCH_EMPTY_LABEL;
}

// Called by showSearchedPerson and chooseYear: both run only after the page has been read (the scene, a choice), so the
// button is always there.
function showSearchLabel() {
  searchOpen.textContent = `${searchLabel()}${SEARCH_OPEN_ARROW}`;
}

// The blur of a field closes its list and gives back the name or the year (setupSearch, setupYears), and on a phone
// closes the keyboard.
function foldSearch() {
  if (searchPanel.contains(document.activeElement)) {
    document.activeElement.blur();
  }
  searchPanel.classList.add(SEARCH_FOLDED_CLASS);
  searchOpen.setAttribute("aria-expanded", "false");
}

// The person field, or the year field when the person one is off (the year view, or /entries not there yet).
function unfoldSearch() {
  searchPanel.classList.remove(SEARCH_FOLDED_CLASS);
  searchOpen.setAttribute("aria-expanded", "true");
  const field = searchInput.disabled ? searchYear : searchInput;
  if (!field.disabled) {
    field.focus();
  }
}

// pointerdown, not a blur of the fields: a tap on a button of the search (Person | Year, the arrows) does not take the
// focus on every phone, and a blur there would fold the search before the click lands.
function setupFoldedSearch() {
  searchOpen.addEventListener("click", unfoldSearch);
  document.addEventListener("pointerdown", (event) => {
    if (!searchPanel.classList.contains(SEARCH_FOLDED_CLASS) && !searchPanel.contains(event.target)) {
      foldSearch();
    }
  });
  searchPanel.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      foldSearch();
    }
  });
  showSearchLabel();
  foldSearch();
}
setupFoldedSearch();

// --- View flag ------------------------------------------------------------------------------------------------------

// The flag "Person | Year" in the search: the pressed button is the view of the page; the other loads the page again
// with that view (?view=year, or no parameter for the person view). Person and year in the address are kept; from the
// year view with a person chosen, that person opens; from the person view, the year view opens on the year of the
// clock with the person chosen where they are (?place).
function setupViewFlag() {
  const current = YEAR_VIEW ? VIEW_YEAR : "person";
  const buttons = { person: document.getElementById("view-person"), [VIEW_YEAR]: document.getElementById("view-year") };
  for (const [view, button] of Object.entries(buttons)) {
    button.setAttribute("aria-pressed", String(view === current));
    button.addEventListener("click", () => {
      if (view === current) {
        return;
      }
      const address = new URL(window.location.href);
      if (view === VIEW_YEAR) {
        address.searchParams.set("view", VIEW_YEAR);
        // The person view goes to the year of its clock, with the person and the place where they are; and with the
        // levels it shows, else the year view (Certain dates by default) could miss the person (Verdi has none).
        if (scenePlaceAndYear !== null) {
          const { place, year } = scenePlaceAndYear();
          address.searchParams.set("year", year);
          address.searchParams.set(PLACE_PARAMETER, place);
          address.searchParams.set("level", LEVEL_CHOICE);
        }
      } else {
        address.searchParams.delete("view");
        // The place is for the year view only.
        address.searchParams.delete(PLACE_PARAMETER);
        // The person chosen in the year view (list or map) opens in the person view, in the year shown: the year
        // stays in the address, so the clock starts there.
        const chosenPerson = yearList?.selected?.person ?? null;
        if (chosenPerson !== null) {
          address.searchParams.set("person", chosenPerson);
        }
      }
      window.location.assign(address);
    });
  }
}
setupViewFlag();

// --- Theme ----------------------------------------------------------------------------------------------------------

// The light / dark switch in the title, two buttons joined like the view flag: the pressed one is the map of the page.
// The other one swaps the base map in place (setStyle), with no reload: the clock, the faces and the card stay where
// they are (a reload started the life again, 2026-12-04). The faces, labels and marks are HTML Markers and survive the
// swap; our own layers (OWN_LAYERS) and the timeless filter are carried into the new style by keepOwnLayers. The
// address always gets ?style=<name> (the default depends on the layout), so a shared link opens in the same map on
// any screen; no storage, so a new visit on the bare address opens the default of its layout.
const STYLE_PARAMETER = "style";
// The layers the page adds to the map (drawPersonScene), each with the source of the same name.
const OWN_LAYERS = ["track-stops", "current-stop"];
const themeButtons = [[document.getElementById("theme-light"), false], [document.getElementById("theme-dark"), true]];

// The new base style as the page shows it: the layers not in TIMELESS_LAYERS hidden (unless ?modern), then our own
// layers and their sources from the style before, on top. `previous` is undefined at the first style of the map.
// The colours of STYLE_COLOR_OVERRIDES for `styleName` go into the paint of their layers.
function keepOwnLayers(previous, next, styleName) {
  const overrides = STYLE_COLOR_OVERRIDES[styleName] ?? {};
  const painted = next.layers.map((layer) => (overrides[layer.id] === undefined
    ? layer
    : { ...layer, paint: { ...layer.paint, ...overrides[layer.id] } }));
  const base = painted.map((layer) => (SHOW_MODERN_MAP || TIMELESS_LAYERS.includes(layer.id)
    ? layer
    : { ...layer, layout: { ...layer.layout, visibility: "none" } }));
  const own = (previous?.layers ?? []).filter((layer) => OWN_LAYERS.includes(layer.id));
  const sources = { ...next.sources };
  for (const layer of own) {
    sources[layer.source] = previous.sources[layer.source];
  }
  return { ...next, sources, layers: [...base, ...own] };
}

// The pressed button, the class of the labels (style.css, .theme-dark) and the address follow the map shown.
function showTheme(dark) {
  for (const [button, forDark] of themeButtons) {
    button.setAttribute("aria-pressed", String(forDark === dark));
  }
  document.documentElement.classList.toggle(DARK_THEME_CLASS, dark);
  const address = new URL(window.location.href);
  address.searchParams.set(STYLE_PARAMETER, dark ? DARK_BASE_STYLE : LIGHT_BASE_STYLE);
  window.history.replaceState(null, "", address);
}

function switchBaseMap(dark) {
  const name = dark ? DARK_BASE_STYLE : LIGHT_BASE_STYLE;
  map.setStyle(BASE_STYLE_ROOT + name, {
    transformStyle: (previous, next) => keepOwnLayers(previous, next, name),
  });
  showTheme(dark);
}

function setupThemeSwitch() {
  for (const [button, forDark] of themeButtons) {
    button.setAttribute("aria-pressed", String(forDark === DARK_BASE_STYLES.includes(BASE_STYLE_NAME)));
    button.addEventListener("click", () => {
      // Before the first style is there, there is nothing to swap; the pressed one is already shown.
      if (!styleLoaded || button.getAttribute("aria-pressed") === "true") {
        return;
      }
      switchBaseMap(forDark);
    });
  }
}
setupThemeSwitch();

// --- Year view ------------------------------------------------------------------------------------------------------

// The windows of years, the same as scene.SPANS of the API: the year alone, then blocks of 2, 5 and 10 years aligned
// on the calendar (1803 -> 1802-1803, 1800-1804, 1800-1809). The first window with an encounter is shown.
const SPANS = [1, 2, 5, 10];
// The camera on the places of a year never zooms in closer than a region: one place alone would fill the screen.
const YEAR_MAX_ZOOM = 6;
// The pair of names in the list: "Lagrange + Cuvier".
const PAIR_SEPARATOR = " + ";
// The head of a place in the year list: open (its people listed under it) or closed (the head alone).
const PLACE_OPEN_SYMBOL = "\u25BE"; // "▾"
const PLACE_CLOSED_SYMBOL = "\u25B8"; // "▸"
// The levels from the strongest: a person present takes the colour of the strongest level of their pairs there.
const LEVEL_ORDER = ["documented", "plausible", "possible"];
// The labels of the places of the year shown (HTML Markers), removed when another year is drawn.
let yearLabels = [];
// The same labels as data for the grouping (arrangeYearLabels): {place, element, text, names, open, year}, in the
// order of the list (most encounters first). Places close on screen share one label ("Paris +3"), as the stop labels
// of the person view: around Paris the names of the year covered each other (2026-12-19, 1794).
let yearLabelItems = [];
// QID of the place chosen in the list, or null: its label always heads its group, marked and with the window under it.
let yearChosenPlace = null;
// Counts the years asked: an answer that is not the latest is dropped (years chosen quickly).
let yearShown = 0;
// The window of the year shown ("1831", "1830-1834"), written under the name of the place chosen, as the year of the
// clock under the current label of the person view (showStopLabel). Set by showYear, null before.
let yearWindowText = null;
// The list of the year shown, kept to come back to it from the card of an encounter.
let yearList = null;
// The faces and leader lines of the encounter shown on the map (HTML Markers), removed when another one is shown.
let yearFaces = [];
// The portraits of the year view, loaded once by startYearView: showYear waits for them, so the faces of the list and
// of the map never start as initials because the index came after the scene.
let yearPortraitsReady = Promise.resolve();

// [first, last] of the window of `span` years holding `year`, aligned on the calendar.
function windowOf(year, span) {
  const first = year - (year % span);
  return [first, first + span - 1];
}

// The smallest span whose window holds a year with an encounter (`counts`: year -> encounters at the levels shown),
// null if even ten years have none.
function chooseSpan(year, counts) {
  const found = SPANS.find((span) => {
    const [first, last] = windowOf(year, span);
    for (let one = first; one <= last; one += 1) {
      if ((counts.get(one) ?? 0) > 0) {
        return true;
      }
    }
    return false;
  });
  return found ?? null;
}

// The scene of a window of years (GET /scene?year=&span=, src/api/scene.py): the encounters active in it.
async function fetchYearScene(year, span) {
  const parameters = new URLSearchParams({ year, span });
  for (const level of LEVELS) {
    parameters.append("level", level);
  }
  const response = await apiFetch(`/scene?${parameters}`);
  if (!response.ok) {
    throw new Error(`API ${response.status}: ${await response.text()}`);
  }
  return response.json();
}

// The encounters of a year scene grouped by place: [{place, encounters: [{id, encounter, stayA, stayB, nameA, nameB,
// qidA, qidB}]}], the place with most encounters first, inside a place the strongest first (rank). The two stays of an
// encounter are at the same place, so the place of the first one is the place of the encounter.
function encountersByPlace(scene) {
  const stays = new Map(scene.stays.map((stay) => [stay.stay_id, stay]));
  const places = new Map(scene.places.map((place) => [place.qid, place]));
  const people = new Map(scene.people.map((person) => [person.qid, person]));
  const perPlace = new Map();
  for (const encounter of scene.encounters) {
    const stayA = stays.get(encounter.stay_a);
    const stayB = stays.get(encounter.stay_b);
    const list = perPlace.get(stayA.place) ?? [];
    list.push({
      id: `${encounter.stay_a}/${encounter.stay_b}`, encounter, stayA, stayB,
      qidA: stayA.person, qidB: stayB.person,
      nameA: people.get(stayA.person).name, nameB: people.get(stayB.person).name,
    });
    perPlace.set(stayA.place, list);
  }
  return [...perPlace]
    .map(([qid, list]) => ({
      place: places.get(qid),
      encounters: list.sort((one, two) => one.encounter.rank - two.encounter.rank),
    }))
    .sort((one, two) => two.encounters.length - one.encounters.length);
}

// The years both people were surely at the place: the common part of the two inner intervals ("1801-1803").
function commonYears(stayA, stayB) {
  const start = stayA.inner_start > stayB.inner_start ? stayA.inner_start : stayB.inner_start;
  const end = stayA.inner_end < stayB.inner_end ? stayA.inner_end : stayB.inner_end;
  return years(start, end);
}

// Groups the labels of the year at the current zoom, greedy as stopLabels: the place chosen first, then the places
// with most encounters; a label closer than LABEL_MERGE_PIXELS to a head joins its group and is hidden. The head shows
// "Paris +3" (a tap opens the names, showStopLabel); the head of the place chosen is marked and shows the window.
function arrangeYearLabels() {
  const chosen = yearLabelItems.filter((label) => label.place.qid === yearChosenPlace);
  const others = yearLabelItems.filter((label) => label.place.qid !== yearChosenPlace);
  const heads = [];
  for (const label of [...chosen, ...others]) {
    const point = map.project([label.place.lon, label.place.lat]);
    const head = heads.find((one) => Math.hypot(one.point.x - point.x, one.point.y - point.y) < LABEL_MERGE_PIXELS);
    if (head) {
      head.names.push(label.place.name);
      label.element.hidden = true;
      label.open = false;
    } else {
      heads.push({ point, names: [label.place.name], label });
      label.element.hidden = false;
    }
  }
  for (const { names, label } of heads) {
    const current = label.place.qid === yearChosenPlace;
    label.names = names;
    label.year = current ? yearWindowText : null;
    label.element.classList.toggle(CURRENT_LABEL_CLASS, current);
    showStopLabel(label);
  }
}
map.on("zoom", arrangeYearLabels);

// The names of the places of the year on the map, centred on their point (style.css, .year-place), grouped when close
// (arrangeYearLabels), then the camera frames them in the free part of the map. No circles: the encounters themselves
// are in the list.
function drawYearPlaceNames(groups) {
  clearYearFaces();
  for (const label of yearLabels) {
    label.remove();
  }
  yearChosenPlace = null;
  yearLabelItems = groups.map(({ place }) => {
    const element = makeElement("div", "stop-label");
    const text = makeElement("span", "year-place");
    element.append(text);
    const label = { place, element, text, names: [place.name], open: false, year: null };
    text.addEventListener("click", () => {
      if (label.names.length > 1) {
        label.open = !label.open;
        showStopLabel(label);
      }
    });
    return label;
  });
  yearLabels = yearLabelItems.map(({ place, element }) => new Marker({ element }).setLngLat([place.lon, place.lat])
    .addTo(map));
  arrangeYearLabels();
  if (groups.length > 0) {
    const points = groups.map(({ place }) => [place.lon, place.lat]);
    map.fitBounds(boundsOf(points), { padding: panelPadding(FIT_PADDING), maxZoom: YEAR_MAX_ZOOM });
  }
}

// The people present at one place of the year, each with the pairs they are in there: [{qid, name, level, pairs:
// [{item, otherQid, otherName}]}], the person who met most first, then by name. `level`: the strongest level of the
// pairs of that person there (the colour of its row and of its face when the whole place is shown).
function peopleOfPlace(group) {
  const people = new Map();
  const add = (qid, name, item, otherQid, otherName) => {
    const person = people.get(qid) ?? { qid, name, pairs: [] };
    person.pairs.push({ item, otherQid, otherName });
    people.set(qid, person);
  };
  for (const item of group.encounters) {
    add(item.qidA, item.nameA, item, item.qidB, item.nameB);
    add(item.qidB, item.nameB, item, item.qidA, item.nameA);
  }
  return [...people.values()]
    .map((person) => ({
      ...person,
      level: LEVEL_ORDER.find((level) => person.pairs.some(({ item }) => item.encounter.level === level)),
    }))
    .sort((one, two) => two.pairs.length - one.pairs.length || one.name.localeCompare(two.name));
}

// "met 5": the people a person met at that place.
function metText(count) {
  return `met ${count}`;
}

// The round face at the start of a row of the year list: the portrait (or the initials) with the ring of the level,
// dashed when plausible, as on the map. `className`: the size of the face (style.css, .year-row-face or
// .year-sub-face).
function yearRowFace(qid, name, level, className) {
  const face = faceElement(name, portraitIndex[qid], ENCOUNTER_COLORS[level]);
  face.classList.add(className, `year-face-${level}`);
  // A real portrait opens enlarged; the face sits inside the button of its row (makeZoomable, insideButton).
  if (portraitIndex[qid] !== undefined) {
    makeZoomable(face, qid, name, true);
  }
  return face;
}

// The text of a row of the year list, next to its face: the name on the first line, the grey line under it.
function yearRowText(name, meta) {
  const text = makeElement("span", "year-pair-text");
  text.append(makeElement("span", "year-pair-names", name), makeElement("span", "year-pair-meta", meta));
  return text;
}

// The list of the year in the card panel, by PEOPLE PRESENT, not by pairs (6 people in Paris are 15 pairs; 20 would be
// 190): a title with the window, the statistics, then one head per place ("▸ PARIS · 6 people · 15 encounters").
// The list opens with every place closed, heads only: the places of a year at a glance. A click on a closed head opens
// it (its people under it, how many each met) and shows all its people on the map; a click on the open head closes it.
// One place open at a time: the place chosen. A click on a person shows that person on the place with the people met
// around, and opens under the row its pairs (other person, years, level); a click on a pair opens its sources.
// `selected` = {place, person, open} (QIDs, person null for the whole place; open: the place shows its people); with
// none, the first place is chosen and shown on the map but closed, so a new year never opens on an empty map. `show`
// false: the map is left as it is (back from a card). The list keeps its scroll, and the row chosen is
// scrolled into view.
function showYearList(title, groups, stats, selected = null, show = true) {
  const chosen = selected ?? (groups.length > 0 ? { place: groups[0].place.qid, person: null, open: false } : null);
  const scroll = selected === null ? 0 : card.scrollTop;
  yearList = { title, groups, stats, selected: chosen };
  sheetOpen.hidden = false;
  card.hidden = false;
  // A person chosen: the list again, then, on a phone, the card closes so the map shows the choice.
  const select = (place, person) => {
    showYearList(title, groups, stats, { place, person, open: true });
    collapseSheet();
  };
  // A head clicked, opened or closed: the map follows the click and shows everybody at that place (a person chosen
  // there is let go). The card stays open, on a phone too: the names are what the click is for.
  const toggle = (place, open) => {
    showYearList(title, groups, stats, { place, person: null, open });
  };
  let chosenRow = null;
  const sections = groups.map((group) => {
    const { place } = group;
    const people = peopleOfPlace(group);
    const placeChosen = chosen !== null && chosen.place === place.qid;
    const placeOpen = placeChosen && chosen.open;
    const section = makeElement("section", "card-side");
    const symbol = placeOpen ? PLACE_OPEN_SYMBOL : PLACE_CLOSED_SYMBOL;
    // Three parts in three colours (style.css): the place, the people, the encounters; the encounters in the green of
    // documented when every encounter there has certain dates.
    const allDocumented = group.encounters.every(({ encounter }) => encounter.level === "documented");
    const encountersPart = makeElement(
      "span", "year-head-encounters", `${CREDIT_SEPARATOR}${encountersText(group.encounters.length)}`,
    );
    encountersPart.classList.toggle("year-head-documented", allDocumented);
    const head = makeElement("button", "year-place-head");
    head.append(
      makeElement("span", "year-head-place", `${symbol} ${place.name}`),
      makeElement("span", "year-head-people", `${CREDIT_SEPARATOR}${people.length} people`),
      encountersPart,
    );
    head.type = "button";
    head.title = placeOpen ? "Hide the people of this place" : "Show everybody at this place";
    head.setAttribute("aria-expanded", String(placeOpen));
    head.classList.toggle("year-pair-selected", placeChosen && chosen.person === null);
    head.addEventListener("click", () => toggle(place.qid, !placeOpen));
    section.append(head);
    if (placeChosen && chosen.person === null) {
      chosenRow = head;
    }
    // A closed place shows its head only.
    for (const person of placeOpen ? people : []) {
      const open = placeChosen && chosen.person === person.qid;
      const row = makeElement("button", "year-pair");
      row.type = "button";
      row.style.setProperty("--ring", ENCOUNTER_COLORS[person.level]);
      row.classList.toggle("year-pair-selected", open);
      row.append(
        yearRowFace(person.qid, person.name, person.level, "year-row-face"),
        yearRowText(person.name, metText(person.pairs.length)),
      );
      // A second click on the open person goes back to the whole place.
      row.addEventListener("click", () => select(place.qid, open ? null : person.qid));
      section.append(row);
      if (open) {
        chosenRow = row;
        for (const { item, otherQid, otherName } of person.pairs) {
          const pair = makeElement("button", "year-pair year-pair-sub");
          pair.type = "button";
          pair.title = "Open the sources";
          pair.style.setProperty("--ring", ENCOUNTER_COLORS[item.encounter.level]);
          pair.append(
            yearRowFace(otherQid, otherName, item.encounter.level, "year-sub-face"),
            yearRowText(
              `${PAIR_SEPARATOR.trim()} ${otherName}`,
              `${commonYears(item.stayA, item.stayB)}, ${LEVEL_NAMES[item.encounter.level].toLowerCase()}`,
            ),
          );
          pair.addEventListener("click", () => showYearCard(item, place));
          section.append(pair);
        }
      }
    }
    return section;
  });
  cardBody.replaceChildren(makeElement("h2", "card-title", title), stats, ...sections);
  card.scrollTop = scroll;
  chosenRow?.scrollIntoView({ block: "nearest" });
  if (show && chosen !== null) {
    const group = groups.find((one) => one.place.qid === chosen.place);
    showPlaceOnMap(group, chosen.person, select);
  }
}

// How many times each value of `keys` appears, the most frequent first (ties by text): [[key, count], ...].
function ranking(keys) {
  const counts = new Map();
  for (const key of keys) {
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return [...counts].sort((one, two) => two[1] - one[1] || String(one[0]).localeCompare(String(two[0])));
}

// The encounters per year at the levels shown, from /years: year -> encounters active in it.
function countsAtLevels(data) {
  return new Map(data.years.map((entry) => [
    entry.year, LEVELS.reduce((total, level) => total + (entry[level] ?? 0), 0),
  ]));
}

// The year with most encounters active in it (the earliest on a tie): {year, count}, null with no encounter.
// Exact for a year; a decade cannot be told from these counts (an encounter counts once in every year it lasts).
function busiestYear(counts) {
  let best = null;
  for (const [year, count] of counts) {
    if (count > 0 && (best === null || count > best.count || (count === best.count && year < best.year))) {
      best = { year, count };
    }
  }
  return best;
}

// The statistics at the top of the list: the window shown (encounters, people, places), the place with most encounters,
// the person met most, and the busiest year of the whole corpus as a link to it (at the levels shown).
function yearStats(scene, groups, counts) {
  const box = makeElement("div", "year-stats");
  const line = (label, value) => {
    const row = makeElement("div", "year-stats-line");
    row.append(makeElement("span", "year-stats-label", label), value);
    box.append(row);
  };
  const people = scene.people.length;
  line("Here", `${encountersText(scene.encounters.length)}, ${people} ${people === 1 ? "person" : "people"}, `
    + `${groups.length} ${groups.length === 1 ? "place" : "places"}`);
  if (groups.length > 0) {
    line("Busiest place", `${groups[0].place.name} (${groups[0].encounters.length})`);
  }
  const names = new Map(scene.people.map((person) => [person.qid, person.name]));
  const met = ranking(groups.flatMap(({ encounters }) => encounters.flatMap((item) => [item.qidA, item.qidB])));
  if (met.length > 0) {
    line("Met most", `${names.get(met[0][0])} (${met[0][1]})`);
  }
  const best = busiestYear(counts);
  if (best !== null) {
    const link = makeElement("button", "year-stats-link", String(best.year));
    link.type = "button";
    link.title = `Show ${best.year}`;
    link.addEventListener("click", () => chooseYear(best.year));
    const value = makeElement("span", "");
    value.append(link, ` (${encountersText(best.count)})`);
    line("Busiest year", value);
  }
  return box;
}

// Removes the faces and leader lines of the year view from the map.
function clearYearFaces() {
  for (const marker of yearFaces) {
    marker.remove();
  }
  yearFaces = [];
  seatedFaces = [];
}

// Shows the people of one place of the year on the map, as in the person view. With `personQid` null: everybody who was
// there, in rows above the place, each with a leader line to it, the ring of the strongest level of their pairs and
// "met N" under the name; a click on a face chooses that person. With a person: that person ON the place (the red ring
// of the person of a scene), the people met in rows above, each with the ring and line style of the level of the pair
// and under the name the level and the years both were there. A click on a face always chooses that person (the same
// rule as on the whole place), so the choice can change from the map; the sources of a pair open from the list (the
// rows under the person). A click on the person opens their portrait with the link to the article, as in the person
// view (makeCentreFace; back to the whole place: the list).
// The camera glides to the place, then pans so the faces are clear of the panels (keepSeatsOnScreen).
// `select(place, person)` updates the list and the map.
function showPlaceOnMap(group, personQid, select) {
  clearYearFaces();
  const { place } = group;
  // The label of the place chosen heads its group, marked, with the window under its name (arrangeYearLabels).
  yearChosenPlace = place.qid;
  arrangeYearLabels();
  const lngLat = [place.lon, place.lat];
  const people = peopleOfPlace(group);
  const person = people.find((one) => one.qid === personQid) ?? null;
  // Seated: [{qid, name, level, lines: [two short lines under the name], click}].
  const seated = person === null
    ? people.map((one) => ({
      qid: one.qid, name: one.name, level: one.level, lines: [LEVEL_SHORT_NAMES[one.level], metText(one.pairs.length)],
      click: () => select(place.qid, one.qid),
    }))
    : person.pairs.map(({ item, otherQid, otherName }) => ({
      qid: otherQid, name: otherName, level: item.encounter.level,
      lines: [LEVEL_SHORT_NAMES[item.encounter.level], commonYears(item.stayA, item.stayB)],
      click: () => select(place.qid, otherQid),
    }));
  // The leader lines first: a Marker added earlier lies under the later ones, so no line crosses a face or a label.
  const leaders = seated.map((one) => {
    const anchor = makeElement("div", `leader-anchor figure-met figure-${one.level}`);
    anchor.style.setProperty("--ring", ENCOUNTER_COLORS[one.level]);
    const line = makeElement("div", "figure-leader");
    anchor.append(line);
    yearFaces.push(new Marker({ element: anchor }).setLngLat(lngLat).addTo(map));
    return { anchor, line };
  });
  const faces = seated.map((one, index) => {
    const element = figureElement({ name: one.name }, portraitIndex[one.qid], ENCOUNTER_COLORS[one.level]);
    element.classList.add("figure-met", `figure-${one.level}`);
    const meta = makeElement("span", "figure-meta");
    meta.append(makeElement("span", "figure-level", one.lines[0]), makeElement("span", "figure-date", one.lines[1]));
    element.querySelector(".figure-name").append(meta);
    element.addEventListener("click", one.click);
    const offset = seatOffset(index, seated.length);
    const marker = new Marker({ element }).setLngLat(lngLat).addTo(map);
    yearFaces.push(marker);
    return { element, marker, leader: leaders[index].line, lngLat, offset, shown: true };
  });
  seatedFaces = faces;
  nudgeSeats(faces);
  if (person !== null) {
    const own = figureElement({ name: person.name }, portraitIndex[person.qid], TRACK_COLOR);
    own.classList.add("figure-main");
    makeCentreFace(own, person.qid, person.name);
    yearFaces.push(new Marker({ element: own }).setLngLat(lngLat).addTo(map));
  }
  // Shown on the next frame: the fade and the pulse start from the hidden state, as when a face appears in the
  // person view.
  requestAnimationFrame(() => {
    for (const element of [...leaders.map((leader) => leader.anchor), ...faces.map((face) => face.element)]) {
      element.classList.add("figure-shown");
    }
  });
  // The faces are checked after the glide: measured before it, they would be in the old view.
  map.once("moveend", () => keepSeatsOnScreen(faces));
  map.easeTo({ center: lngLat, duration: CAMERA_JUMP_SECONDS * MILLISECONDS_PER_SECOND });
}

// The card of one encounter of the year: both people, the place, each side with its sources (cardSide, as in the person
// view), the licences, and a button back to the list. The side of a person is found by its stay.
async function showYearCard(item, place) {
  const back = makeElement("button", "notice-button", "← All the encounters"); // "←"
  back.type = "button";
  back.addEventListener("click", () => {
    showYearList(yearList.title, yearList.groups, yearList.stats, yearList.selected, false);
  });
  cardBody.replaceChildren(back, makeElement("p", "card-loading", "Loading the sources..."));
  try {
    const data = await fetchCard(item.id);
    const qidOf = (side) => (side.stay.stay_id === item.stayA.stay_id ? item.qidA : item.qidB);
    cardBody.replaceChildren(
      back,
      makeElement("h2", "card-title", NAME_LIST_FORMAT.format([item.nameA, item.nameB])),
      makeElement("div", "card-where", place.name),
      makeElement("p", "card-attribution", NOT_PROOF_TEXT),
      cardSide(data.side_a, place.name, qidOf(data.side_a), item.encounter.level),
      cardSide(data.side_b, place.name, qidOf(data.side_b), item.encounter.level),
      cardAttribution(),
    );
  } catch (error) {
    console.error("Card:", error);
    cardBody.replaceChildren(back, makeElement("p", "card-loading", "The sources could not be loaded (see the console)."));
  }
}

// The choice the year view opens with when it comes from the person view (initialYearChoice), used once: the person at
// the place asked, else the person at the first place where they have an encounter in the window, else the place
// asked open with everybody, else null (the first place, closed, as always).
function initialSelection(groups) {
  const asked = initialYearChoice;
  initialYearChoice = null;
  if (asked === null) {
    return null;
  }
  const hasPerson = (group) => group.encounters.some((item) => item.qidA === asked.person || item.qidB === asked.person);
  const atPlace = groups.find((group) => group.place.qid === asked.place);
  const withPerson = atPlace !== undefined && hasPerson(atPlace) ? atPlace : groups.find(hasPerson);
  if (withPerson !== undefined) {
    return { place: withPerson.place.qid, person: asked.person, open: true };
  }
  return atPlace === undefined ? null : { place: atPlace.place.qid, person: null, open: true };
}

// "6 encounters in 1 place".
function yearSummary(encounters, places) {
  return `${encountersText(encounters)} in ${places} ${places === 1 ? "place" : "places"}`;
}

// The picture of one year: the window chosen from /years (the year alone, else 2, 5, 10 years), the scene of that
// window, the place names on the map and the list of the encounters. The time bar says which window is shown: "1803",
// or "1800-1804" with "No encounters in 1803" (the window is always written on screen, spec.md "Year view").
async function showYear(year) {
  yearShown += 1;
  const request = yearShown;
  document.title = `${year}${TITLE_SEPARATOR}${SITE_NAME}`;
  clockDate.textContent = String(year);
  clockPlace.textContent = "Loading...";
  try {
    const counts = countsAtLevels(await yearsReady);
    const span = chooseSpan(year, counts);
    if (span === null) {
      if (request === yearShown) {
        const [first, last] = windowOf(year, SPANS[SPANS.length - 1]);
        drawYearPlaceNames([]);
        card.hidden = true;
        // No list for this year: nothing to open again, and no portrait in Credits.
        yearList = null;
        scenePeople = [];
        sheetOpen.hidden = true;
        clockPlace.textContent = `No encounters in ${first}-${last}`;
      }
      return;
    }
    const scene = await fetchYearScene(year, span);
    await yearPortraitsReady;
    if (request !== yearShown) {
      return;
    }
    const groups = encountersByPlace(scene);
    // Credits lists the portraits of the people of this window, as in the person view.
    scenePeople = scene.people;
    drawYearPlaceNames(groups);
    const summary = yearSummary(scene.encounters.length, groups.length);
    const windowText = span === 1 ? String(year) : `${scene.window.first}-${scene.window.last}`;
    clockDate.textContent = windowText;
    yearWindowText = windowText;
    clockPlace.textContent = span === 1 ? summary : `No encounters in ${year}${CREDIT_SEPARATOR}${summary}`;
    showYearList(`Encounters in ${windowText}`, groups, yearStats(scene, groups, counts), initialSelection(groups));
    console.log(`year ${year}: span ${span}, ${summary}`);
  } catch (error) {
    if (request !== yearShown) {
      return;
    }
    console.error("Year scene:", error);
    clockPlace.textContent = "";
    showLoadError("data", error instanceof TypeError);
  }
}

// The year view starts when the map is there: the year of the address, or the busiest year.
// The controls of the person view (buttons, track) are hidden by style.css.
function startYearView() {
  document.body.classList.add("year-view");
  timebar.classList.remove("loading");
  // The portraits for the faces of the encounters (fetchPortraits never fails: no index, initials).
  yearPortraitsReady = fetchPortraits().then((portraits) => {
    portraitIndex = portraits;
  });
  if (chosenYear !== null) {
    showYear(chosenYear);
    return;
  }
  // No year in the address: the busiest year, so the view never opens on an empty map.
  clockDate.textContent = "Loading...";
  clockPlace.textContent = "";
  yearsReady.then((data) => {
    const best = busiestYear(countsAtLevels(data));
    if (best !== null) {
      chooseYear(best.year);
    }
  }).catch(() => {});
}

// --- Levels ---------------------------------------------------------------------------------------------------------

// The selector of the levels in the time bar. A choice loads the page again with ?level=<choice> (the other parameters
// kept), like the search: the scene is built once per page. The default choice leaves the address clean.
function openLevelChoice(choice) {
  const address = new URL(window.location.href);
  if (choice === DEFAULT_LEVEL_CHOICE) {
    address.searchParams.delete("level");
  } else {
    address.searchParams.set("level", choice);
  }
  window.location.assign(address);
}

function setupLevels() {
  const levelSelect = document.getElementById("level");
  const options = Object.entries(LEVEL_CHOICES).map(([choice, { label }]) => {
    const option = makeElement("option", "", label);
    option.value = choice;
    return option;
  });
  levelSelect.replaceChildren(...options);
  levelSelect.value = LEVEL_CHOICE;
  levelSelect.addEventListener("change", () => openLevelChoice(levelSelect.value));
  levelSelect.disabled = false;
}
setupLevels();

// A scene with nothing to see at the levels chosen: no encounter at all (Verdi with "Documented"), or `hidden`
// encounters that never come on screen (Agatha Christie before the stop order of schedule: her window fell while she
// was elsewhere). A notice in the middle of the map pauses the clock and offers a choice. "Continue" closes it and plays
// the journeys of the person anyway; each other level choice where the person HAS encounters (counts of /entries) opens
// the same person with that choice. Without /entries only "Continue" is offered.
function showEmptyNotice(person, hidden) {
  const notice = document.getElementById("notice");
  const body = document.getElementById("notice-body");
  const buttons = document.getElementById("notice-buttons");
  // " with certain dates": the level chosen, after the noun ("No encounters with certain dates for Verdi.").
  const qualifier = LEVEL_CHOICE === "all" ? "" : ` with ${LEVEL_CHOICES[LEVEL_CHOICE].label.toLowerCase()}`;
  const text = hidden === 0
    ? `No encounters${qualifier} for ${person.name}.`
    : `${hidden} ${hidden === 1 ? "encounter" : "encounters"}${qualifier} for ${person.name}, not on the track.`;
  const hint = hidden === 0
    ? "Continue to see the journeys only, or show other encounters."
    : "The dates fall while the journey is elsewhere. Continue to see the journeys only, or show other encounters.";
  body.replaceChildren(makeElement("p", "notice-text", text), makeElement("p", "notice-hint", hint));
  // Continue: the journeys only (the box turned on), since there is no meeting to jump to.
  const close = () => {
    notice.hidden = true;
    showJourneys();
    playClock(true);
  };
  const continueButton = makeElement("button", "notice-button notice-continue", "Continue");
  continueButton.type = "button";
  continueButton.addEventListener("click", close);
  buttons.replaceChildren(continueButton);
  playClock(false);
  notice.hidden = false;
  entriesReady.then((entries) => {
    const entry = entries.people.find((one) => one.qid === person.qid);
    if (entry === undefined) {
      return;
    }
    const suggestions = Object.entries(LEVEL_CHOICES)
      .map(([choice, { levels, label: choiceLabel }]) => ({
        choice,
        choiceLabel,
        count: levels.reduce((total, level) => total + (entry[level] ?? 0), 0),
      }))
      .filter(({ choice, count }) => choice !== LEVEL_CHOICE && count > 0)
      .map(({ choice, choiceLabel, count }) => {
        const button = makeElement("button", "notice-button", `${choiceLabel} (${count})`);
        button.type = "button";
        button.addEventListener("click", () => openLevelChoice(choice));
        return button;
      });
    buttons.prepend(...suggestions);
  }).catch(() => {});
}

// The map or the scene could not be loaded: the same notice as an empty scene, with the reason and a "Reload" button,
// instead of a striped bar and nothing else. `what` names what is missing ("map", "data"). `blocked`: the request
// never got an answer: a blocker (seen 2026-11-15 with NoScript on *.azurecontainerapps.io and tiles.openfreemap.org;
// ad block lists may block the shared Azure domain too) or no network; otherwise the API answered with an error status.
function showLoadError(what, blocked) {
  const notice = document.getElementById("notice");
  const text = blocked ? `The ${what} of Coeval Atlas could not be reached.` : `The server of Coeval Atlas answered with an error.`;
  const hint = blocked
    ? "An ad blocker or a script blocker (such as NoScript) may block it: allow this site, then reload. Or check the connection."
    : "Try again in a minute.";
  document.getElementById("notice-body").replaceChildren(
    makeElement("p", "notice-text", text),
    makeElement("p", "notice-hint", hint),
  );
  const reload = makeElement("button", "notice-button notice-continue", "Reload");
  reload.type = "button";
  reload.addEventListener("click", () => window.location.reload());
  document.getElementById("notice-buttons").replaceChildren(reload);
  notice.hidden = false;
}

// Asks before opening `url` in a new tab, in the notice panel ("Open the Wikipedia article of X?", Open / Cancel), not
// with the browser's confirm(): that dialog blocks the page and the animation. The clock pauses while asking and plays
// again after the answer if it was playing.
function askToOpen(what, url) {
  const safe = safeLinkUrl(url);
  if (safe === null) {
    console.warn("Link refused:", url);
    return;
  }
  const notice = document.getElementById("notice");
  const wasPlaying = clockIsPlaying !== null && clockIsPlaying();
  if (playClock !== null) {
    playClock(false);
  }
  const answer = (open) => {
    notice.hidden = true;
    if (open) {
      window.open(safe, "_blank", "noopener,noreferrer");
    }
    if (wasPlaying) {
      playClock(true);
    }
  };
  document.getElementById("notice-body").replaceChildren(
    makeElement("p", "notice-text", `Open ${what}?`),
    makeElement("p", "notice-hint", "It opens in a new tab."),
  );
  const cancel = makeElement("button", "notice-button", "Cancel");
  cancel.type = "button";
  cancel.addEventListener("click", () => answer(false));
  const open = makeElement("button", "notice-button notice-continue", "Open");
  open.type = "button";
  open.addEventListener("click", () => answer(true));
  document.getElementById("notice-buttons").replaceChildren(cancel, open);
  notice.hidden = false;
}

// The legend of the levels (index.html, #legend-open and #legend): a small button always on screen with the three rings
// in miniature, and a panel it opens and closes: what every level shares (LEGEND_NOTE), then one row per level (the
// ring, the name, what sets it apart; the levels not shown dimmed). The colours come from ENCOUNTER_COLORS, the one place for them.
const legendButton = document.getElementById("legend-open");
const legendPanel = document.getElementById("legend");

// A ring in the colour and line of a level (solid, dashed, dotted, as the faces).
function legendRing(level) {
  const ring = makeElement("span", `legend-ring legend-ring-${level}`);
  ring.style.setProperty("--ring", ENCOUNTER_COLORS[level]);
  return ring;
}

function setLegendOpen(open) {
  legendPanel.hidden = !open;
  // One panel at a time in that corner: the legend closes the "Did you know?" box (setupFacts).
  if (open) {
    document.getElementById("fact").hidden = true;
  }
  legendButton.setAttribute("aria-expanded", String(open));
}

function setupLegend() {
  legendButton.replaceChildren(...LEGEND.map(({ level }) => legendRing(level)));
  const items = LEGEND.map(({ level, label, text }) => {
    const item = makeElement("div", "legend-item");
    item.classList.toggle("legend-off", !LEVELS.includes(level));
    if (!Object.values(LEVEL_CHOICES).some((choice) => choice.levels.includes(level))) {
      item.title = NOT_LOADED_TITLE;
    }
    const words = makeElement("span", "legend-words");
    words.append(makeElement("span", "legend-label", label), makeElement("span", "legend-text", text));
    item.append(legendRing(level), words);
    return item;
  });
  document.getElementById("legend-items").replaceChildren(...items);
  document.getElementById("legend-note").textContent = LEGEND_NOTE;
  legendButton.addEventListener("click", () => setLegendOpen(legendPanel.hidden));
  document.getElementById("legend-close").addEventListener("click", () => setLegendOpen(false));
}
setupLegend();

// --- Introduction ---------------------------------------------------------------------------------------------------

// The introduction (index.html, #intro): what a plausible encounter is, and examples that open a scene at once. It opens
// by itself only at the FIRST visit and only on the bare address (no parameter): a shared link to a person or a year
// goes straight to its scene. "About" in the title opens it again. A modal dialog: while it is open the rest of the
// page cannot be used, and the clock of the scene behind is paused; closing it plays again.
const introPanel = document.getElementById("intro");
// The key in the browser storage that says the introduction was seen. Storage can be off or throw (private windows,
// blocked storage): then the introduction simply opens at every bare visit.
const INTRO_SEEN_KEY = "meetime.introSeen";
const INTRO_SEEN_VALUE = "1";

function introSeen() {
  try {
    return window.localStorage.getItem(INTRO_SEEN_KEY) === INTRO_SEEN_VALUE;
  } catch {
    return false;
  }
}

function rememberIntroSeen() {
  try {
    window.localStorage.setItem(INTRO_SEEN_KEY, INTRO_SEEN_VALUE);
  } catch {
    // Nothing to do: without storage the introduction comes back at the next bare visit.
  }
}

// True while the introduction is on screen: runClock reads it to start paused.
function introOpen() {
  return introPanel.open;
}

// Whether the clock plays again when the introduction closes: it was playing when "About" opened it, or it had not
// started yet (the first visit, the scene still loading).
let introResume = true;

// showModal, not show: the browser makes the rest of the page inert (no click, no keyboard focus) and dims it with the
// backdrop (style.css) until the dialog closes. Nothing else to block by hand.
function openIntro() {
  introResume = clockIsPlaying === null || clockIsPlaying();
  playClock?.(false);
  introPanel.showModal();
  introPanel.querySelector(".intro-example")?.focus();
}

// Every way out ends here: "Explore on my own" (introPanel.close), and Escape, which the browser turns into a close of
// the dialog by itself.
function onIntroClosed() {
  rememberIntroSeen();
  if (introResume) {
    playClock?.(true);
  }
}

function setupIntro() {
  document.getElementById("intro-open").addEventListener("click", openIntro);
  document.getElementById("intro-close").addEventListener("click", () => introPanel.close());
  introPanel.addEventListener("close", onIntroClosed);
  // An example is a plain link (it reloads the page on its scene): only remember that the introduction was seen.
  for (const example of introPanel.querySelectorAll(".intro-example")) {
    example.addEventListener("click", rememberIntroSeen);
  }
  const bareAddress = window.location.search === "";
  if (bareAddress && !introSeen()) {
    openIntro();
  }
}
setupIntro();

// --- Did you know -----------------------------------------------------------------------------------------------------

// The "Did you know?" box (index.html, #fact-open and #fact): one fact at random from did_you_know.json (written by
// src/retrieval/did_you_know.py, read by hand: documented pairs only), once per tab when the page opens, and another at
// every "Another". The sentence says "both in <place> in <year>", never "met": a documented encounter is co-presence
// (NOT_PROOF_TEXT). "Show <year>" opens the year view on the first person of the pair at that place. It sits where the
// legend opens, and the two close each other. Not over the introduction: at the first visit the introduction speaks.
const factPanel = document.getElementById("fact");
const factButton = document.getElementById("fact-open");
// Served with the site, next to the page.
const FACTS_URL = "did_you_know.json";
// The key in the session storage that says the box was shown in this tab: a change of person or view reloads the page,
// and the box must not come back at every reload. Storage off or throwing: it shows at every page.
const FACT_SHOWN_KEY = "meetime.factShown";
const FACT_SHOWN_VALUE = "1";
// The only level of the facts (did_you_know.py).
const FACT_LEVEL = "documented";
// The facts loaded, and the index of the one on screen (null: none yet).
let facts = [];
let factIndex = null;

function factShownInTab() {
  try {
    return window.sessionStorage.getItem(FACT_SHOWN_KEY) === FACT_SHOWN_VALUE;
  } catch {
    return false;
  }
}

function rememberFactShown() {
  try {
    window.sessionStorage.setItem(FACT_SHOWN_KEY, FACT_SHOWN_VALUE);
  } catch {
    // Nothing to do: without storage the box comes back at the next page.
  }
}

// The address of the year view on a fact: the year, the first person chosen at the place, the level of the facts.
// QIDs and year come from our own file; only checked values go in.
function factAddress(fact) {
  const parameters = new URLSearchParams({ view: VIEW_YEAR, year: fact.year, level: FACT_LEVEL });
  if (QID_PATTERN.test(fact.a.qid) && QID_PATTERN.test(fact.place.qid)) {
    parameters.set("person", fact.a.qid);
    parameters.set(PLACE_PARAMETER, fact.place.qid);
  }
  return `?${parameters}`;
}

// A fact at random, never the one on screen twice in a row.
function showFact() {
  if (facts.length === 0) {
    return;
  }
  let index = Math.floor(Math.random() * facts.length);
  if (facts.length > 1 && index === factIndex) {
    index = (index + 1) % facts.length;
  }
  factIndex = index;
  const fact = facts[index];
  const level = makeElement("span", "intro-level intro-documented", LEVEL_NAMES[FACT_LEVEL]);
  const sentence = makeElement(
    "p", "fact-text", `${fact.a.name} and ${fact.b.name} were both in ${fact.place.name} in ${fact.year}.`,
  );
  document.getElementById("fact-body").replaceChildren(
    level, sentence, makeElement("p", "notice-hint", NOT_PROOF_TEXT),
  );
  const show = makeElement("a", "notice-button notice-continue", `Show ${fact.year}`);
  show.href = factAddress(fact);
  const another = makeElement("button", "notice-button", "Another");
  another.type = "button";
  another.addEventListener("click", showFact);
  document.getElementById("fact-buttons").replaceChildren(another, show);
  setLegendOpen(false);
  factPanel.hidden = false;
  rememberFactShown();
}

// The file with the page; the title button shows only once it is there. A failed load leaves no button and no box.
async function setupFacts() {
  document.getElementById("fact-close").addEventListener("click", () => {
    factPanel.hidden = true;
  });
  factButton.addEventListener("click", showFact);
  try {
    const response = await fetch(FACTS_URL);
    if (!response.ok) {
      throw new Error(`${FACTS_URL}: ${response.status}`);
    }
    facts = await response.json();
  } catch (error) {
    console.error("Facts:", error);
    return;
  }
  factButton.hidden = false;
  if (!factShownInTab() && !introOpen()) {
    showFact();
  }
}
setupFacts();

// --- Privacy --------------------------------------------------------------------------------------------------------

// The privacy notice (index.html, #privacy): a modal dialog like the introduction, opened from the introduction and from
// Credits. Over the introduction the clock is already paused, and closing the notice goes back to the introduction.
// From Credits the clock pauses while the notice is open and plays again after, if it was playing.
const privacyPanel = document.getElementById("privacy");
// Whether the clock plays again when the notice closes.
let privacyResume = false;

function openPrivacy() {
  privacyResume = !introOpen() && clockIsPlaying !== null && clockIsPlaying();
  playClock?.(false);
  privacyPanel.showModal();
  document.getElementById("privacy-close").focus();
}

function setupPrivacy() {
  document.getElementById("privacy-open").addEventListener("click", openPrivacy);
  document.getElementById("privacy-close").addEventListener("click", () => privacyPanel.close());
  // "Close" and Escape both end here.
  privacyPanel.addEventListener("close", () => {
    if (privacyResume) {
      playClock?.(true);
    }
  });
}
setupPrivacy();

// --- Portrait -------------------------------------------------------------------------------------------------------

// The enlarged portrait (index.html, #portrait): a modal dialog like the privacy notice, opened by a click (or a tap) on
// a face in the card of an encounter or in the list of the year (a tap on the face, not on the rest of its row), and on
// the map by the face at the centre (makeCentreFace). Not by the faces met on the map: they already have their own
// click (the card, the choice of a person). Under the portrait a button opens the Wikipedia article in a new tab: the
// dialog is already the question of askToOpen. The clock pauses while the portrait is open and plays again after, if it
// was playing.
const portraitPanel = document.getElementById("portrait");
const portraitImage = document.getElementById("portrait-image");
const portraitCaption = document.getElementById("portrait-caption");
const portraitArticle = document.getElementById("portrait-article");
// Keys that open the portrait from a face with the keyboard focus, as on a button.
const ZOOM_KEYS = ["Enter", " "];
// Whether the clock plays again when the portrait closes.
let portraitResume = false;

// Opens the portrait of `qid` enlarged: the whole image, the name, the credit line (the same as in the card) and the
// button to the Wikipedia article (hidden when safeLinkUrl refuses the URL).
function openPortrait(qid, name) {
  const portrait = portraitIndex[qid];
  if (portrait === undefined) {
    return;
  }
  portraitImage.src = PORTRAITS_DIR + portrait.file;
  portraitImage.alt = name;
  const credit = portraitCredit(qid);
  portraitCaption.replaceChildren(makeElement("div", "portrait-name", name), ...(credit === null ? [] : [credit]));
  const article = safeLinkUrl(wikipediaUrl(qid));
  portraitArticle.hidden = article === null;
  if (article !== null) {
    portraitArticle.href = article;
  }
  portraitResume = clockIsPlaying !== null && clockIsPlaying();
  playClock?.(false);
  portraitPanel.showModal();
  document.getElementById("portrait-close").focus();
}

// A face that opens its portrait: a click or a tap, or Enter and Space with the focus on it (a div, so it is made
// focusable and announced as a button by hand). `insideButton`: the face is part of a row button of the year list. There
// the click stops at the face (the row would choose the person), and the face gets no focus and no role: a button
// inside a button is not allowed, and the keyboard keeps the row; the same portrait opens from the card of the pair.
function makeZoomable(face, qid, name, insideButton = false) {
  const label = `${name}: enlarge the portrait`;
  face.classList.add("face-zoom");
  face.title = label;
  face.addEventListener("click", (event) => {
    event.stopPropagation();
    openPortrait(qid, name);
  });
  if (insideButton) {
    return;
  }
  face.tabIndex = 0;
  face.setAttribute("role", "button");
  face.setAttribute("aria-label", label);
  face.addEventListener("keydown", (event) => {
    if (ZOOM_KEYS.includes(event.key)) {
      event.preventDefault();
      openPortrait(qid, name);
    }
  });
}

// The face at the centre of the map (the person of the scene, or the person chosen in the year view): a real portrait
// opens enlarged, with the button to the article (openPortrait); initials have nothing to enlarge and ask to open the
// article (askToOpen), as before. The click on the wrapper, the title on the face: the face has its own title (the
// name), which the browser would show instead.
function makeCentreFace(figure, qid, name) {
  const face = figure.querySelector(".face");
  if (portraitIndex[qid] !== undefined) {
    face.classList.add("face-zoom");
    face.title = `${name}: enlarge the portrait`;
    figure.addEventListener("click", () => openPortrait(qid, name));
    return;
  }
  face.title = `${name}: open the Wikipedia article`;
  figure.addEventListener("click", () => askToOpen(`the Wikipedia article of ${name}`, wikipediaUrl(qid)));
}

function setupPortrait() {
  document.getElementById("portrait-close").addEventListener("click", () => portraitPanel.close());
  // A click outside the box lands on the dialog itself (it has no padding, the box fills it): the backdrop. A tap there
  // closes it too, the natural gesture on a phone.
  portraitPanel.addEventListener("click", (event) => {
    if (event.target === portraitPanel) {
      portraitPanel.close();
    }
  });
  // "Close", Escape and the backdrop all end here.
  portraitPanel.addEventListener("close", () => {
    if (portraitResume) {
      playClock?.(true);
    }
  });
}
setupPortrait();

// The scene does not wait for the map either: asked at once, so a blocked API shows its notice even when the map never
// loads; drawn when the map is there. A fetch that never reaches the API throws a TypeError ("NetworkError" in Firefox,
// "Failed to fetch" in Chrome); an error status is a plain Error (fetchPersonScene).
const sceneReady = YEAR_VIEW ? null : Promise.all([fetchPersonScene(PERSON_QID, LEVELS), fetchPortraits()]);
sceneReady?.catch((error) => {
  console.error("Person scene:", error);
  timebar.classList.remove("loading");
  clockDate.textContent = "The scene could not be loaded";
  showLoadError("data", error instanceof TypeError);
});

// The list of the people does not wait for the map: it comes with the page.
// Asked once; the search and the note of an empty scene (the counts of the person per level) both read it.
const entriesReady = fetchEntries();
entriesReady.then(setupSearch).catch((error) => {
  console.error("Entries:", error);
  searchInput.placeholder = "The search could not be loaded";
});

// The years with encounters come with the page too, for the year combo.
const yearsReady = fetchYears();
yearsReady.then(setupYears).catch((error) => {
  console.error("Years:", error);
  searchYear.placeholder = "No years";
});

// On a narrow map (640 px or less) MapLibre shows its credits compact, the (i) button, but OPEN, over the time bar.
// Closed at the start, as MapLibre itself does at the first drag of the map (_updateCompactMinimize in maplibre-gl.mjs:
// it removes this class): the (i) stays on screen, a tap opens the credits again. MapLibre adds the class only when it
// switches to compact, so once closed it stays closed.
const ATTRIBUTION_OPEN_CLASS = "maplibregl-compact-show";

function closeAttribution() {
  map.getContainer().querySelector(`.${ATTRIBUTION_OPEN_CLASS}`)?.classList.remove(ATTRIBUTION_OPEN_CLASS);
}

// The style must be loaded before sources and layers can be added.
map.on("load", async () => {
  closeAttribution();
  if (!SHOW_MODERN_MAP) {
    hideModernLayers();
  }
  applyColorOverrides(BASE_STYLE_NAME);
  styleLoaded = true;
  if (YEAR_VIEW) {
    startYearView();
    return;
  }
  // The download and the drawing apart: a bug in the drawing can throw a TypeError too, and must not read as an ad
  // blocker in the notice. A failed download is already reported (sceneReady.catch).
  let scene;
  let portraits;
  try {
    [scene, portraits] = await sceneReady;
  } catch {
    return;
  }
  portraitIndex = portraits;
  timebar.classList.remove("loading");
  try {
    drawPersonScene(scene, PERSON_QID, portraits);
  } catch (error) {
    console.error("Person scene:", error);
    clockDate.textContent = "The scene could not be drawn (see the console)";
  }
});
