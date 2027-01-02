const DAY = 86400000;

/** The lines of the price graph, and which are on before anyone chooses. */
export const LINES = { average: "Average", lowest: "Lowest", highest: "Highest" };
export const DEFAULT_LINES = ["average"];

/** Reads the lines kept in a link. An empty choice is kept too. */
export function linesFromParam(value) {
  if (value === null) return DEFAULT_LINES;
  return Object.keys(LINES).filter(key => value.split(",").includes(key));
}
export const linesToParam = lines => {
  const chosen = Object.keys(LINES).filter(key => lines.includes(key));
  return chosen.join() === DEFAULT_LINES.join() ? null : chosen.join(",") || "none";
};

/** Runs of days in a row. A day without listings ends a run, so it shows as a gap. */
export function dayRuns(days) {
  const runs = [];
  days.forEach((day, index) => {
    const time = Date.parse(day.date);
    if (index && time - Date.parse(days[index - 1].date) === DAY) runs.at(-1).push(index);
    else runs.push([index]);
  });
  return runs;
}

/** Round axis values that cover the visible lines only. */
export function priceTicks(days, lines, count = 4) {
  const values = days.flatMap(day => lines.map(line => day[line]));
  if (!values.length) return [];
  const [low, high] = [Math.min(...values), Math.max(...values)];
  const rough = (high - low || high * 0.2 || 1) / count;
  const size = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 5, 10].find(factor => factor * size >= rough) * size;
  const ticks = [];
  for (let value = Math.max(0, Math.floor((low - step * 0.1) / step) * step); ; value += step) {
    ticks.push(Number(value.toPrecision(12)));
    if (value >= high) return ticks;
  }
}
