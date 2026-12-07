/* Council Project Report: builds a printed briefing from the published project data.
   "Changes since last report" compares against data/report-baseline.json, the snapshot
   saved when the previous report went out. */
(() => {
  const M = window.MTP;
  const esc = M.esc;
  const ACTIVE_EXCLUDE = new Set(["Completed", "Canceled"]);
  const ATTN_STATUS = new Set(["Delayed", "At risk", "On hold"]);
  const ATTN_BUDGET = new Set(["Over budget", "At risk"]);
  const STALE_DAYS = 60;

  const statusTone = { "On track": "", "Not started": "none", "At risk": "warn", "Delayed": "bad", "On hold": "hold", "Completed": "info", "Canceled": "none" };
  const budgetTone = { "Within budget": "", "Under budget": "info", "At risk": "warn", "Over budget": "bad", "Pending/TBD": "none" };
  const tag = (v, tones) => `<span class="tag ${tones[v] ?? "none"}">${esc(v || "Not set")}</span>`;
  const day = iso => iso ? new Date(String(iso).slice(0, 10) + "T12:00:00Z") : null;
  const short = iso => iso ? new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }).format(day(iso)) : "—";
  const pct = p => (p.percentComplete ?? "") === "" ? "—" : `${p.percentComplete}%`;
  const daysSince = iso => iso ? Math.floor((Date.now() - day(iso)) / 864e5) : Infinity;

  async function getJson(url) {
    const r = await fetch(url + (url.includes("?") ? "&" : "?") + "t=" + Date.now(), { cache: "no-store" });
    if (!r.ok) throw new Error(`${url}: ${r.status}`);
    return r.json();
  }

  function changesSince(now, before) {
    const old = new Map(before.map(p => [p.id, p]));
    const out = [];
    for (const p of now) {
      const o = old.get(p.id);
      if (!o) { out.push(`<li><b>${esc(p.name)}</b> (${esc(p.department)}) added to the public list, ${tag(p.projectStatus, statusTone)}</li>`); continue; }
      const parts = [];
      if (o.projectStatus !== p.projectStatus) parts.push(`status <span class="from">${esc(o.projectStatus)}</span> → ${tag(p.projectStatus, statusTone)}`);
      if (o.budgetStatus !== p.budgetStatus) parts.push(`budget <span class="from">${esc(o.budgetStatus)}</span> → ${tag(p.budgetStatus, budgetTone)}`);
      if ((o.percentComplete ?? null) !== (p.percentComplete ?? null)) parts.push(`progress ${pct(o)} → <b>${pct(p)}</b>`);
      if (o.endDate !== p.endDate) parts.push(`end date ${short(o.endDate)} → <b>${short(p.endDate)}</b>`);
      if (!parts.length && (o.narrative || "") !== (p.narrative || "")) parts.push("latest update revised");
      if (parts.length) out.push(`<li><b>${esc(p.name)}</b>: ${parts.join("; ")}</li>`);
      old.delete(p.id);
    }
    for (const o of old.values()) out.push(`<li><b>${esc(o.name)}</b> (${esc(o.department)}) removed from the public list</li>`);
    return out;
  }

  function render(data, baseline) {
    const all = data.projects;
    const visible = all.filter(p => !M.agedOut(p.projectStatus, p.endDate));
    const active = visible.filter(p => !ACTIVE_EXCLUDE.has(p.projectStatus));
    const count = (list, f) => list.filter(f).length;
    const prevIds = new Set((baseline?.projects || []).filter(p => p.projectStatus === "Completed").map(p => p.id));
    const newlyDone = all.filter(p => p.projectStatus === "Completed" && !prevIds.has(p.id));
    const attention = active.filter(p => ATTN_STATUS.has(p.projectStatus) || ATTN_BUDGET.has(p.budgetStatus));
    const stale = active.filter(p => daysSince(p.lastUpdated) > STALE_DAYS && !attention.includes(p));
    const changes = baseline ? changesSince(all, baseline.projects) : null;

    const tiles = [
      ["Active projects", active.length],
      ["On track", count(active, p => p.projectStatus === "On track")],
      ["Not started", count(active, p => p.projectStatus === "Not started")],
      ["Delayed, at risk or on hold", count(active, p => ATTN_STATUS.has(p.projectStatus)), true],
      ["Over budget", count(active, p => p.budgetStatus === "Over budget"), true],
      ["Completed this period", newlyDone.length],
    ].map(([l, n, flag]) => `<div class="tile${flag && n ? " flag" : ""}"><div class="n">${n}</div><div class="l">${l}</div></div>`).join("");

    const attnHtml = attention.length ? attention.map(p => `
      <div class="attn${p.projectStatus === "Delayed" || p.budgetStatus === "Over budget" ? " bad" : ""}">
        <div class="t">${esc(p.name)} <span class="note">· ${esc(p.department)}</span></div>
        <div>${tag(p.projectStatus, statusTone)} ${tag(p.budgetStatus, budgetTone)} · ${pct(p)} complete · ends ${short(p.endDate)}</div>
        ${p.narrative ? `<p>${esc(p.narrative.split("\n")[0].slice(0, 320))}${p.narrative.length > 320 ? "…" : ""}</p>` : ""}
      </div>`).join("") : `<p class="note">No projects are delayed, at risk, on hold or over budget.</p>`;

    const staleHtml = stale.length ? `<h3>Not updated in over ${STALE_DAYS} days</h3><ul class="changes">${stale.map(p =>
      `<li><b>${esc(p.name)}</b> (${esc(p.department)}), last updated <span class="stale">${short(p.lastUpdated)}</span></li>`).join("")}</ul>` : "";

    const byDept = new Map();
    for (const p of [...active].sort((a, b) => a.department.localeCompare(b.department) || a.name.localeCompare(b.name))) {
      if (!byDept.has(p.department)) byDept.set(p.department, []);
      byDept.get(p.department).push(p);
    }
    const tableHtml = [...byDept].map(([dept, list]) => `
      <h3>${esc(dept)} (${list.length})</h3>
      <table><thead><tr><th style="width:38%">Project</th><th>Status</th><th>Complete</th><th>Schedule</th><th>Budget</th><th>Updated</th></tr></thead><tbody>
      ${list.map(p => `<tr><td>${esc(p.name)}${p.cipNumber ? `<br><span class="note">CIP ${esc(p.cipNumber)}</span>` : ""}</td>
        <td>${tag(p.projectStatus, statusTone)}</td><td class="num">${pct(p)}</td>
        <td class="num">${short(p.startDate)} –<br>${short(p.endDate)}</td><td>${tag(p.budgetStatus, budgetTone)}</td>
        <td class="num${daysSince(p.lastUpdated) > STALE_DAYS ? " stale" : ""}">${short(p.lastUpdated)}</td></tr>`).join("")}
      </tbody></table>`).join("");

    const reportDate = new Intl.DateTimeFormat("en-US", { dateStyle: "long", timeZone: "America/New_York" }).format(new Date());
    document.getElementById("report").innerHTML = `
      <header class="top">
        <div><p class="eyebrow">Town of Middletown, Rhode Island</p><h1>Council Project Report</h1></div>
        <div class="meta"><div><b>${reportDate}</b></div>
          <div>Data as of ${short(data.publishedOn)}</div>
          ${baseline ? `<div>Changes since ${short(baseline.snapshotOn)}</div>` : ""}</div>
      </header>
      <section class="tiles" aria-label="At a glance">${tiles}</section>

      <h2>Changes since last report</h2>
      ${changes == null ? `<p class="note">This is the first report; changes will be listed from the next one.</p>`
        : changes.length ? `<ul class="changes">${changes.join("")}</ul>`
        : `<p class="note">No project changes since ${short(baseline.snapshotOn)}. Departments have not updated any public project in this period.</p>`}

      <h2>Needs attention</h2>
      ${attnHtml}
      ${staleHtml}

      <h2>All active projects</h2>
      ${tableHtml || `<p class="note">No active projects.</p>`}

      <footer><span>Source: department updates in the Town's Projects in Motion records.</span>
        <span>Live details: <a href="https://projects.middletownri.gov">projects.middletownri.gov</a></span></footer>`;
  }

  Promise.all([getJson("data/projects.json"), getJson("data/report-baseline.json").catch(() => null)])
    .then(([data, baseline]) => render(data, baseline))
    .catch(e => { document.getElementById("report").innerHTML = `<p class="err">The report could not load: ${esc(e.message)}</p>`; });
})();
