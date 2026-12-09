// Search: type a question in plain words ("Hapoel 3P% in away games", "most rebounds per 40 centers last 5",
// "Maccabi Tel Aviv points allowed in the Winner League", "Vezenkov") and get the answer, computed live by the
// leaderboards engine, plus every page, player and team that matches.
(function () {
  'use strict';
  const root = document.getElementById('search-app');
  if (!root) return;
  const el = (tag, attrs = {}, ...kids) => {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) { if (v == null || v === false) continue; if (k === 'class') n.className = v; else if (k.startsWith('on')) n.addEventListener(k.slice(2), v); else n.setAttribute(k, v === true ? '' : v); }
    for (const k of kids.flat(Infinity)) if (k != null && k !== false) n.append(k.nodeType ? k : document.createTextNode(String(k)));
    return n;
  };
  const norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const STOP = new Set(['the', 'and', 'for', 'with', 'who', 'what', 'which', 'show', 'me', 'give', 'get', 'list', 'all', 'are', 'is', 'has', 'have', 'most', 'best', 'top', 'in', 'of', 'a', 'an', 'to', 'by', 'on', 'at', 'per', 'game', 'games', 'this', 'season', 'how', 'many', 'much', 'does', 'do', 'our', 'we', 'us', 'team', 'teams', 'player', 'players', 'stats', 'stat', 'league', 'vs', 'against', 'from', 'since', 'last', 'than', 'more', 'less', 'over', 'under']);

  // ---------- stat vocabulary: [regex, key, opts] ----------
  // opts.t = teams-only, opts.p = players-only, opts.low = lower is better
  const STATS = [
    [/three[- ]?point(er)?s?\s*(percentage|%|pct|shooting)|3\s?pt?\s?%|3p%|from three|from 3\b|3-point shooting|three point accuracy/, 'p3'],
    [/two[- ]?point(er)?s?\s*(percentage|%|pct)|2\s?pt?\s?%|2p%/, 'p2'],
    [/free[- ]?throw\s*(percentage|%|pct|shooting)|ft\s?%|from the line %/, 'pft'],
    [/three[- ]?point(er)?s?\s*attempt|3pa\b|threes attempted|three attempts/, 'fga3'],
    [/two[- ]?point(er)?s?\s*attempt|2pa\b/, 'fga2'],
    [/free[- ]?throw\s*attempt|fta\b|trips to the line|free throws attempted|gets to the line/, 'fta'],
    [/threes?( made)?\b|3pm\b|made threes|three[- ]?pointers?( made)?|triples/, 'fgm3'],
    [/two[- ]?pointers?( made)?|2pm\b/, 'fgm2'],
    [/free throws?( made)?|ftm\b/, 'ftm'],
    [/effective field[- ]?goal|efg/, 'efg'],
    [/true shooting|ts%|\bts\b/, 'ts'],
    [/field[- ]?goal\s*(percentage|%|pct)|fg\s?%|shooting percentage/, 'pfg'],
    [/points per shot|pts\/shot/, 'pps'],
    [/opp(onent)? ppp|ppp allowed|points per possession allowed/, 'toppp', { t: true, low: true }],
    [/\bppp\b|points per (play|possession)|pts\/play/, 'ppp'],
    [/offensive rebound(ing)?\s*(%|percentage|rate)|orb%|oreb%/, 'orbp'],
    [/defensive rebound(ing)?\s*(%|percentage|rate)|drb%|dreb%/, 'drbp'],
    [/rebound(ing)?\s*(%|percentage|rate)|trb%|reb%/, 'trbp', { p: true }],
    [/offensive rebounds?|offensive boards|oreb\b|orb\b/, 'oreb'],
    [/defensive rebounds?|defensive boards|dreb\b|drb\b/, 'dreb'],
    [/assist[- ]?to[- ]?turnover|ast\/to|a\/to|ast to/, 'astTo'],
    [/assist\s*(%|percentage|rate)|ast%/, 'astp'],
    [/turnover\s*(%|percentage|rate)|tov%|to%/, 'tovp', { low: true }],
    [/forced turnovers|turnovers forced|takeaways/, 'forcedTov', { t: true }],
    [/fouls? drawn|draws? fouls|drawn fouls|\bfd\b/, 'fd'],
    [/double[- ]?doubles?/, 'dd', { p: true }],
    [/triple[- ]?doubles?/, 'td', { p: true }],
    [/20\+?[- ]?point games|20 points games|games with 20/, 'g20', { p: true }],
    [/10\+?[- ]?rebound games/, 'g10r', { p: true }],
    [/season high|career high|highest scoring game|high points|most points in a game/, 'hiPts', { p: true }],
    [/usage|usg/, 'usg', { p: true }],
    [/plus[- ]?minus|\+\/-|\+-|on[- ]court impact/, 'pm', { p: true }],
    [/pir per 40|pir\/40/, 'pir40', { p: true }],
    [/points per 40|pts\/40/, 'pts40', { p: true }],
    [/\bpir\b|valuation|efficiency rating|index rating|ranking points/, 'pir'],
    [/stocks|steals? (and|\+) blocks?/, 'stocks', { p: true }],
    [/\bpra\b|points rebounds assists/, 'pra', { p: true }],
    [/net rating|\bnet\b|point differential per 100/, 'net', { t: true }],
    [/offensive rating|ortg|offensive efficiency|best offense|worst offense|\boffense\b/, 'ortg', { t: true }],
    [/defensive rating|drtg|defensive efficiency|\bdefen[cs]e\b/, 'drtg', { t: true, low: true }],
    [/\bpace\b|tempo|possessions per/, 'pace', { t: true }],
    [/margin|point differential|point difference|scoring margin/, 'margin', { t: true }],
    [/win(ning)?\s*(%|percentage|pct)|record|\bwins?\b(?! and)|standings/, 'wpct', { t: true }],
    [/points allowed|allows? points|allowed points|opponent points|opp points|points conceded|concede/, 'opts', { t: true, low: true }],
    [/assists?|\bast\b|apg|dimes/, 'ast'],
    [/rebounds?|boards|\breb\b|rpg/, 'reb'],
    [/steals?|\bstl\b|spg/, 'stl'],
    [/blocks?|\bblk\b|bpg|rejections|blocked shots/, 'blk'],
    [/turnovers?|\btov\b|giveaways|\bto\b/, 'tov', { low: true }],
    [/fouls?|\bpf\b/, 'pf', { low: true }],
    [/minutes|\bmin\b|mpg|playing time/, 'min', { p: true }],
    [/points|\bpts\b|scor(ing|er|ers|es)|ppg/, 'pts']
  ];
  // which tab each key lives in, per view (must match leaders.js)
  const TAB = {
    players: { trad: 'gp gs min pts fgm2 fga2 p2 fgm3 fga3 p3 ftm fta pft oreb dreb reb ast stl tov blk blka pf fd pir pm', shoot: 'fgm fga pfg efg ts r3 ftr pps ppp pts2 pts3 ptsFt', adv: 'usg astp astTo tovp orbp drbp trbp stlp blkp pir40 pts40 pm40 pra stocks', misc: 'wpct dd td g20 g10r hiPts hiReb hiAst hiPir' },
    teams: { trad: 'gp wpct pts fgm2 fga2 p2 fgm3 fga3 p3 ftm fta pft oreb dreb reb ast stl tov blk blka pf fd pir', opp: 'opts op2 op3 ofga3 ofta otov', adv: 'tppp toppp ortg drtg net pace margin astRate astTo stlp blkp forcedTov ts', four: 'efg tovp orbp ftr drbp', shoot: 'pfg r3 pps ppp pts2 pts3 ptsFt' }
  };
  const tabOf = (view, key) => Object.entries(TAB[view]).find(([, v]) => v.split(' ').includes(key))?.[0] || null;
  const TEAM_KEY = { astp: 'astRate', usg: null, pm: null, ppp: 'tppp' };
  const NAT = { israeli: 'Israel', american: 'United States of America', greek: 'Greece', spanish: 'Spain', serbian: 'Serbia', french: 'France', italian: 'Italy', turkish: 'Turkey', lithuanian: 'Lithuania', german: 'Germany', slovenian: 'Slovenia', croatian: 'Croatia', montenegrin: 'Montenegro', latvian: 'Latvia', bosnian: 'Bosnia and Herzegovina', canadian: 'Canada', australian: 'Australia', argentinian: 'Argentina', brazilian: 'Brazil', georgian: 'Georgia', polish: 'Poland', czech: 'Czech Republic' };
  const LEAGUE_ALIAS = { il: ['winner league', 'winner', 'israeli league', 'israel league', 'ligat', 'israeli', 'domestic'], el: ['euroleague', 'euro league'], ec: ['eurocup', 'euro cup'], lba: ['serie a', 'italian league', 'lega', 'lba'], acb: ['acb', 'liga endesa', 'spanish league'], bbl: ['bbl', 'bundesliga', 'german league'], gr: ['greek league', 'gbl', 'greece league'], aba: ['aba', 'adriatic'], nbl: ['nbl'], vtb: ['vtb'], bsl: ['bsl', 'turkish league', 'super lig'], lkl: ['lkl', 'lithuanian league'], fr: ['lnb', 'betclic', 'french league'] };
  const TEAM_ALIAS = { barca: 'barcelona', 'red star': 'zvezda', 'crvena': 'zvezda', fener: 'fenerbahce', efes: 'anadolu efes', pao: 'panathinaikos', pana: 'panathinaikos', oly: 'olympiacos', olympiakos: 'olympiacos', milano: 'milan', armani: 'milan', virtus: 'bologna', bayern: 'munich', zalgiris: 'kaunas', asvel: 'villeurbanne', baskonia: 'vitoria', 'real': 'real madrid' };
  const GENERIC = new Set(['basket', 'basketball', 'bc', 'fc', 'kk', 'club', 'tel', 'aviv', 'the', 'b.c.', 'sad', 'bk', 'de', 'city']);

  let IDX = null;
  const parse = (q0) => {
    let q = ' ' + norm(q0).replace(/(\d)\.(\d)/g, '$1d$2').replace(/[?!.,;]/g, ' ').replace(/(\d)d(\d)/g, '$1.$2').replace(/\s+/g, ' ') + ' ';
    for (const [a, b] of Object.entries(TEAM_ALIAS)) q = q.replace(new RegExp(`\\b${a}\\b`, 'g'), b);
    const P = { chips: [], state: { min: 'q' } };
    // every league at once ("guards under 26 in all leagues")
    const ALL_RE = /\b(all (?:the )?leagues|every league|any league|across (?:the |all )?leagues|all competitions|every competition|in europe|european leagues)\b/;
    if (ALL_RE.test(q)) { P.all = true; q = q.replace(ALL_RE, ' '); }
    // league
    let lg = null;
    for (const [k, al] of Object.entries(LEAGUE_ALIAS)) if (IDX.leagues.some((l) => l[0] === k) && al.some((a) => new RegExp(`\\b${a}\\b(?! players)`).test(q))) { lg = k; break; }
    // nationality ("israeli players")
    for (const [adj, nat] of Object.entries(NAT)) if (new RegExp(`\\b${adj}s?\\b(?= players| player| guards| forwards| centers| bigs)`).test(q) || new RegExp(`\\b${adj}s\\b`).test(q)) { P.state.nat = nat; P.chips.push(nat + ' players'); break; }
    // opponent: "vs X" / "against X"
    const oppM = q.match(/\b(?:vs\.?|versus|against|v)\s+([a-z' ]{3,40}?)(?=\s(?:in|on|at|per|last|since|from|home|away|with|when|this|wins?|loss(?:es)?)\b|\s*$)/);
    let oppTeam = null;
    if (oppM) { oppTeam = findTeam(' ' + oppM[1] + ' ', lg); if (oppTeam) q = q.replace(oppM[0], ' '); }
    const team = findTeam(q, lg) || (/\bhapoel\b|\bwe\b|\bour\b|\bus\b/.test(q) && !/\bhapoel (holon|jerusalem|haifa|beer|eilat|galil|gilboa|be'er|haemek|afula)/.test(q) ? IDX.teams.find((t) => t[4] === (lg || 'el') && t[0] === IDX.hap) : null);
    if (!lg) lg = oppTeam?.[4] || team?.[4] || 'el';
    // player
    const player = findPlayer(q, lg);
    const L = IDX.leagues.find((l) => l[0] === lg);
    P.lg = lg; P.base = L ? L[2] : ''; P.leagueName = L ? L[1] : lg;
    // stat
    let stat = null, statM = null;
    for (const [re, key, o = {}] of STATS) { const m = re.exec(q); if (m) { stat = { key, ...o }; statM = m; break; } }
    // a threshold on that stat: "3P% over 38", "at least 15 points", "over 40% from three"
    const CMP = { over: 'min', above: 'min', 'at least': 'min', 'more than': 'min', 'greater than': 'min', '>=': 'min', '>': 'min', minimum: 'min', under: 'max', below: 'max', 'less than': 'max', 'at most': 'max', '<=': 'max', '<': 'max', maximum: 'max' };
    const CMPRE = '(over|above|at least|more than|greater than|>=|>|minimum|under|below|less than|at most|<=|<|maximum)';
    if (statM) {
      const after = q.slice(statM.index + statM[0].length), before = q.slice(0, statM.index);
      const ma = new RegExp(`^\\s*(?:of |is |at |with )?${CMPRE}\\s*(\\d+(?:\\.\\d+)?)\\s*%?`).exec(after);
      const mb = new RegExp(`${CMPRE}\\s*(\\d+(?:\\.\\d+)?)\\s*%?\\s*(?:of |in |from )?$`).exec(before);
      const mm = ma || mb;
      if (mm) {
        P.thr = { side: CMP[mm[1]], v: mm[2] };
        if (ma) q = before + statM[0] + ' ' + after.slice(ma[0].length); else q = before.slice(0, mb.index) + ' ' + q.slice(statM.index);
      }
    }
    // view
    const wantsPlayers = /\b(player|players|who|leader|leaders|leads|top scorer|scorers|guards?|forwards?|centers?|bigs|bench|starters?|rookies?|young|veterans?)\b/.test(q);
    let view = player || wantsPlayers ? 'players' : (team || /\bteams?\b/.test(q) || stat?.t) ? 'teams' : 'players';
    if (stat?.t && !player) view = 'teams';
    if (stat?.p) view = 'players';
    let key = stat?.key || (view === 'teams' ? 'wpct' : 'pts');
    if (view === 'teams' && TEAM_KEY[key] !== undefined) { if (TEAM_KEY[key]) key = TEAM_KEY[key]; else view = 'players'; }
    if (/\bper 40\b|per40|\/40/.test(q) && view === 'players' && (key === 'pir' || key === 'pts')) key = key === 'pir' ? 'pir40' : 'pts40';
    const S = P.state;
    S.view = view; S.tab = tabOf(view, key) || 'trad'; S.sort = key; S.display = 'table';
    const low = /\b(fewest|least|lowest|worst|bottom|less|fewer|minimum)\b/.test(q), best = /\b(best|top|leaders?|leads?)\b/.test(q), worst = /\bworst\b/.test(q);
    S.dir = low ? 1 : -1;
    if (stat?.low) S.dir = worst ? -1 : best || !/\b(most|highest|more|many)\b/.test(q) ? 1 : -1;
    if (stat?.low && low) S.dir = 1;
    // mode
    if (/\bper 40\b|per40/.test(q) && view === 'players' && !/40$/.test(key)) { S.mode = 'p40'; P.chips.push('per 40 minutes'); }
    else if (/\bper 100\b|per possession/.test(q)) { S.mode = 'p100'; P.chips.push('per 100 possessions'); }
    else if (/\btotals?\b|in total|overall total/.test(q)) { S.mode = 'tot'; P.chips.push('totals'); }
    else S.mode = 'game';
    // game filters
    if (/\b(home|at home|home games)\b/.test(q)) { S.loc = 'home'; P.chips.push('home games'); } else if (/\b(away|road|on the road)\b/.test(q)) { S.loc = 'away'; P.chips.push('away games'); }
    if (/\b(wins|won|victories|in wins|when (we|they) win)\b/.test(q)) { S.res = 'w'; P.chips.push('wins'); } else if (/\b(losses|lost|defeats|in losses|when (we|they) lose)\b/.test(q)) { S.res = 'l'; P.chips.push('losses'); }
    const ln = q.match(/\blast (\d{1,2}|three|five|ten|two|four)\s*(games?|matches)?\b/); const W = { two: 2, three: 3, four: 4, five: 5, ten: 10 };
    if (ln) { S.last = String(W[ln[1]] || Number(ln[1])); P.chips.push(`last ${S.last} games`); } else if (/\blast game\b/.test(q)) { S.last = '1'; P.chips.push('last game'); }
    const rr = q.match(/\brounds? (\d{1,2})\s*(?:-|to|–|and)\s*(\d{1,2})\b/), rf = q.match(/\b(?:since|from|after) round (\d{1,2})\b/), r1 = q.match(/\bin round (\d{1,2})\b/);
    if (rr) { S.rFrom = rr[1]; S.rTo = rr[2]; P.chips.push(`rounds ${rr[1]}–${rr[2]}`); } else if (rf) { S.rFrom = rf[1]; P.chips.push(`from round ${rf[1]}`); } else if (r1) { S.rFrom = r1[1]; S.rTo = r1[1]; P.chips.push(`round ${r1[1]}`); }
    if (oppTeam) { S.opp = oppTeam[0]; P.chips.push('against ' + oppTeam[1]); }
    if (view === 'players') {
      if (/\b(bench|off the bench|reserves|sixth man|subs)\b/.test(q)) { S.role = 'b'; P.chips.push('off the bench'); } else if (/\b(starters?|starting|started)\b/.test(q)) { S.role = 's'; P.chips.push('as a starter'); }
      if (/\bguards?\b/.test(q)) S.pos = 'Guard'; else if (/\bforwards?\b/.test(q)) S.pos = 'Forward'; else if (/\b(centers?|centres?|bigs?|big men)\b/.test(q)) S.pos = 'Center';
      if (S.pos) P.chips.push(S.pos.toLowerCase() + 's');
      const UNIT = '(?!\\s*(?:%|cm|min|mins|minutes|points|pts|games|rebounds|assists))';
      const mins = q.match(/\b(?:at least|minimum|min|over|more than)\s+(\d{1,2})\s*(?:min|mins|minutes)\b/) || q.match(/\b(\d{1,2})\+\s*(?:min|mins|minutes)\b/);
      if (mins) { S.min = mins[1]; P.minSet = true; P.chips.push(`${mins[1]}+ minutes a game`); q = q.replace(mins[0], ' '); }
      const gps = q.match(/\b(?:at least|minimum|min|over|more than)\s+(\d{1,2})\s*games\b/) || q.match(/\b(\d{1,2})\+\s*games\b/);
      if (gps) { S.gp = gps[1]; P.chips.push(`${gps[1]}+ games`); q = q.replace(gps[0], ' '); }
      const htU = q.match(/\b(?:taller than|over|above|at least)\s+(1[6-9]\d|2[0-2]\d)\s*(?:cm)?\b/) || q.match(/\b(?:taller than|over|above|at least)\s+(2\.\d\d)\s*m\b/);
      const htD = q.match(/\b(?:shorter than|under|below|at most)\s+(1[6-9]\d|2[0-2]\d)\s*(?:cm)?\b/) || q.match(/\b(?:shorter than|under|below|at most)\s+(2\.\d\d|1\.\d\d)\s*m\b/);
      const cm = (x) => (x.includes('.') ? Math.round(Number(x) * 100) : Number(x));
      if (htU) { const n = cm(htU[1]) + (/taller|over|above/.test(htU[0]) ? 1 : 0); S.ht = `r${n}-`; P.chips.push(`${n} cm or taller`); q = q.replace(htU[0], ' '); }
      else if (htD) { const n = cm(htD[1]) - (/shorter|under|below/.test(htD[0]) ? 1 : 0); S.ht = `r-${n}`; P.chips.push(`${n} cm or shorter`); q = q.replace(htD[0], ' '); }
      else if (/\b(tall|bigs)\b/.test(q) && !S.pos) S.ht = '205';
      const okAge = (n) => n >= 16 && n <= 45;
      const aR = q.match(/\b(?:aged?|ages|between)\s+(\d{2})\s*(?:-|to|–|and)\s*(\d{2})\b/) || q.match(/\b(\d{2})\s*(?:-|to|–)\s*(\d{2})\s*(?:years? old|year olds?|yo)\b/);
      const aU = q.match(new RegExp(`\\b(?:under|younger than|below)\\s+(\\d{2})\\b${UNIT}`)), aU2 = q.match(/\b(\d{2})\s*(?:or younger|and younger|and under|or under)\b/);
      const aO = q.match(new RegExp(`\\b(?:over|older than|above)\\s+(\\d{2})\\b${UNIT}`)), aO2 = q.match(/\b(\d{2})\s*(?:or older|and older|and over|or over|\+)(?=\s|$)/);
      if (aR && okAge(+aR[1]) && okAge(+aR[2])) { S.age = `r${aR[1]}-${aR[2]}`; P.chips.push(`aged ${aR[1]}–${aR[2]}`); }
      else if (aU && okAge(+aU[1])) { S.age = `r-${+aU[1] - 1}`; P.chips.push(`${+aU[1] - 1} or younger`); }
      else if (aU2 && okAge(+aU2[1])) { S.age = `r-${aU2[1]}`; P.chips.push(`${aU2[1]} or younger`); }
      else if (aO && okAge(+aO[1])) { S.age = `r${+aO[1] + 1}-`; P.chips.push(`${+aO[1] + 1} or older`); }
      else if (aO2 && okAge(+aO2[1])) { S.age = `r${aO2[1]}-`; P.chips.push(`${aO2[1]} or older`); }
      else if (/\b(young|u23|rookies?|youngsters?)\b/.test(q)) { S.age = 'u23'; P.chips.push('23 or younger'); } else if (/\b(veterans?|older)\b/.test(q)) { S.age = '30'; P.chips.push('30 or older'); }
      if (team) { S.team = team[0]; P.chips.unshift(team[1]); }
      if (player) { S.q = player[0].toLowerCase(); S.min = '0'; P.chips.unshift(player[0]); }
      else if (!P.minSet && (S.team || S.loc || S.res || S.last || S.opp || S.rFrom || S.role)) S.min = S.team ? '0' : '5';
    } else if (team) { P.highlight = team[0]; P.chips.unshift(team[1]); }
    if (P.thr) { S[P.thr.side === 'min' ? 'vmin' : 'vmax'] = P.thr.v; P.chips.push(`${P.thr.side === 'min' ? 'at least' : 'at most'} ${P.thr.v}`); }
    if (P.all) P.chips.unshift('all leagues');
    P.team = team; P.player = player; P.key = key; P.view = view; P.found = !!(stat || player || team || P.chips.length);
    return P;
  };
  function findTeam(q, lg) {
    let best = null, bestScore = 0;
    for (const t of IDX.teams) {
      const [code, name, tv, href, tl] = t;
      const words = norm(name).split(/[^a-z0-9']+/).filter((w) => w.length > 2 && !GENERIC.has(w));
      let score = 0;
      for (const w of words) if (new RegExp(`\\b${w}\\b`).test(q)) score += w === 'hapoel' || w === 'maccabi' || w === 'real' ? 1 : 2;
      if (new RegExp(`\\b${norm(name)}\\b`).test(q)) score += 5;
      if (/tel aviv/.test(norm(name)) && /tel aviv/.test(q)) score += 1;
      if (!score) continue;
      if (lg && tl === lg) score += 0.5; if (!lg && tl === 'el') score += 0.3; if (code === IDX.hap) score += 0.2;
      if (score > bestScore) { best = t; bestScore = score; }
    }
    return bestScore >= 2 ? best : null;
  }
  function findPlayer(q, lg) {
    let best = null, bs = 0;
    for (const p of IDX.players) {
      const [name, , , , pl] = p; const w = norm(name).split(/\s+/).filter((x) => x.length > 2);
      if (!w.length) continue;
      const last = w[w.length - 1];
      let s = 0;
      if (new RegExp(`\\b${norm(name).replace(/[.*+?^${}()|[\]\\]/g, '')}\\b`).test(q)) s = 10;
      else if (last.length >= 4 && new RegExp(`\\b${last}\\b`).test(q)) { s = 3; if (w.length > 1 && new RegExp(`\\b${w[0]}\\b`).test(q)) s = 6; }
      if (!s) continue;
      if (pl === lg) s += 0.5; if (pl === 'el') s += 0.2;
      if (s > bs) { best = p; bs = s; }
    }
    return bs >= 3 ? best : null;
  }

  // ---------- pages / players / teams text search ----------
  const words = (q) => norm(q).split(/[^a-z0-9%+]+/).filter((w) => w.length > 2 && !STOP.has(w));
  function textResults(q, P) {
    const ws = words(q); if (!ws.length) return { pages: [], players: [], teams: [] };
    const sc = (title, extra) => { const t = norm(title), e = norm(extra || ''); let s = 0; for (const w of ws) { if (new RegExp(`\\b${w}`).test(t)) s += 3; else if (new RegExp(`\\b${w}`).test(e)) s += 1; } return s; };
    const pages = IDX.pages.map((p) => [p, sc(p[0], p[2].join(' ')) + (p[3] === P.lg ? 0.5 : 0)]).filter(([, s]) => s >= 3).sort((a, b) => b[1] - a[1]).slice(0, 10).map(([p]) => p);
    const players = IDX.players.map((p) => [p, sc(p[0])]).filter(([, s]) => s >= 3).sort((a, b) => b[1] - a[1] || (a[0][4] === 'el' ? -1 : 1)).slice(0, 8).map(([p]) => p);
    const teams = IDX.teams.map((t) => [t, sc(t[1])]).filter(([, s]) => s >= 3).sort((a, b) => b[1] - a[1]).slice(0, 6).map(([t]) => t);
    return { pages, players, teams };
  }


  // ---------- one question over every league: run the leaderboards engine per league, merge the lists ----------
  function allLeagues(P) {
    const box = el('div', { class: 'sr-answer-body' }, el('p', { class: 'muted' }, 'Checking every league…'));
    const statLabel = el('span', {});
    const sec = el('section', { class: 'card sr-answer' }, el('div', { class: 'sr-head' }, el('h2', {}, 'Answer — all leagues')),
      el('p', { class: 'sr-understood' }, el('span', { class: 'muted' }, 'I understood: '), el('span', { class: 'chip' }, 'players'), statLabel, P.chips.map((c) => el('span', { class: 'chip' }, c))), box);
    const rows = [], hidden = el('div', { hidden: true }), noPos = []; let col = null, done = 0;
    const lgs = IDX.leagues;
    const paint = () => {
      rows.sort((a, b) => (a.v - b.v) * (P.state.dir === 1 ? 1 : -1));
      const top = rows.slice(0, 40);
      if (col) statLabel.replaceChildren(el('span', { class: 'chip hot' }, 'sorted by ' + col[1] + (P.state.dir === 1 ? ' (lowest first)' : '')));
      box.replaceChildren(
        el('p', { class: 'muted small' }, `${rows.length} player${rows.length === 1 ? '' : 's'} match in ${done} of ${lgs.length} leagues${done < lgs.length ? ' (still loading…)' : ''}. Raw numbers in each player's own league — no league adjustment.${noPos.length ? ` No positions in the data of: ${noPos.join(', ')} — they are left out of a position search.` : ''}`),
        top.length ? el('div', { class: 'scroll tm-scroll' }, el('table', { class: 'tm-table pl-table' },
          el('thead', {}, el('tr', {}, ['#', 'Player', 'Team', 'League', 'GP', 'MIN', col ? col[1] : ''].map((h, i) => el('th', { class: i === 0 || i > 3 ? 'num' : null }, h)))),
          el('tbody', {}, top.map((r, i) => el('tr', {}, el('td', { class: 'num muted' }, String(i + 1)), el('td', {}, el('a', { href: r.href }, r.name)), el('td', {}, r.team), el('td', {}, el('a', { href: r.lgHref }, r.lg)),
            el('td', { class: 'num' }, String(r.gp)), el('td', { class: 'num' }, r.mpg.toFixed(1)), el('td', { class: 'num' }, el('strong', {}, r.txt))))))) : el('p', { class: 'muted' }, done < lgs.length ? 'Loading…' : 'No player matches these filters in any league.'),
        hidden);
    };
    lgs.forEach(([k, name, base]) => {
      const host = el('div', {}); hidden.append(host);
      window.HTA_LEADERS.mount(host, { url: base + 'leaders.json', base, compact: true, limit: 1, state: { ...P.state },
        onReady: ({ list, cols, value, fmt, D }) => {
          if (P.state.pos && D && D.p.every((p) => !p[3])) noPos.push(name);
          const c = cols.find((x) => x[0] === P.state.sort); if (!c) return; col = col || c;
          for (const x of list) { const v = value(x, c); if (typeof v !== 'number' || !Number.isFinite(v)) continue; rows.push({ name: x.name, href: x.href, team: x.team.tv, lg: name, lgHref: base + 'leaders.html', gp: x.gp, mpg: x.gp ? x.min / x.gp : 0, v, txt: fmt(v, c) }); }
        } }).catch(() => null).finally(() => { done++; paint(); });
    });
    paint();
    return sec;
  }
  // ---------- UI ----------
  const input = el('input', { type: 'search', class: 'sr-input', placeholder: 'Ask anything: “Hapoel 3P% in away games”, “most rebounds per 40 centers last 5”, “Vezenkov”…', 'aria-label': 'Search the site', autofocus: true });
  const out = el('div', { class: 'sr-out' });
  const examples = ['guards under 26 with 3P% over 38 in all leagues', 'Hapoel 3P% in away games', 'who leads Hapoel in assists', 'most rebounds per 40 centers last 5 games', 'best defense in the Winner League', 'Maccabi Tel Aviv points allowed', 'top scorers off the bench', 'Hapoel players against Real Madrid', 'turnover % guards', 'israeli players points', 'Vezenkov', 'fast break', 'injury report', 'travel'];
  root.replaceChildren(el('div', { class: 'card sr-box' }, el('form', { onsubmit: (e) => { e.preventDefault(); run(); } }, input, el('button', { type: 'submit', class: 'btn' }, 'Search')),
    el('p', { class: 'muted small sr-ex' }, 'Try: ', examples.map((x, i) => [i ? ' · ' : '', el('a', { href: '#', onclick: (e) => { e.preventDefault(); input.value = x; run(); } }, x)]))), out);
  let timer = null;
  input.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(run, 350); });

  function run() {
    const q = input.value.trim();
    const u = new URL(location.href); if (q) u.searchParams.set('q', q); else u.searchParams.delete('q'); history.replaceState(null, '', u);
    if (!q || !IDX) { out.replaceChildren(); return; }
    const P = parse(q), T = textResults(q, P);
    const parts = [];
    if (/\b(per|player efficiency|win shares?|ws|ows|dws|bpm|obpm|dbpm|box plus[- ]?minus|vorp|net points|kills|strength of schedule|sos|shooting fouls?|psf|dsf|zones?|at the rim|corner 3|mid[- ]range)\b/i.test(q) && !/\bper (40|100|game|possession)\b/i.test(q)) {
      const lgs = IDX.pages.filter((p) => /advanced\.html$/.test(p[1])), best = lgs.find((p) => p[3] === P.lg) || lgs[0];
      if (best) { parts.push(el('section', { class: 'card sr-answer' }, el('div', { class: 'sr-head' }, el('h2', {}, 'Advanced metrics'), el('a', { class: 'btn', href: best[1] }, 'Open →')),
        el('p', {}, 'PER, win shares, box plus-minus, VORP, net points, shooting by zone, shooting fouls, kills and strength of schedule: ', lgs.map((p, i) => [i ? ' · ' : '', el('a', { href: p[1] }, IDX.leagues.find((l) => l[0] === p[3])?.[1] || p[3])])))); P.found = false; }
    }
    if (/\b(rapm|apm|adjusted plus[- ]?minus|impact|o-?rapm|d-?rapm|offensive impact|defensive impact)\b/i.test(q)) {
      const lgs = IDX.pages.filter((p) => /impact\.html$/.test(p[1]));
      const best = lgs.find((p) => p[3] === P.lg) || lgs[0];
      if (best) parts.push(el('section', { class: 'card sr-answer' }, el('div', { class: 'sr-head' }, el('h2', {}, 'Impact ratings'), el('a', { class: 'btn', href: best[1] }, 'Open →')),
        el('p', {}, 'Adjusted plus-minus (APM), RAPM, offensive and defensive impact for every player, and points per possession for players and teams: ', lgs.map((p, i) => [i ? ' · ' : '', el('a', { href: p[1] }, IDX.leagues.find((l) => l[0] === p[3])?.[1] || p[3])]))));
      P.found = false;
    }
    if (P.found && P.all && P.view === 'players') parts.push(allLeagues(P));
    else if (P.found) {
      const params = new URLSearchParams(); for (const [k, v] of Object.entries(P.state)) if (v !== '' && v != null) params.set(k, String(v));
      const link = `${P.base}leaders.html?${params}`;
      const box = el('div', { class: 'sr-answer-body' }, el('p', { class: 'muted' }, 'Working it out…'));
      const statLabel = el('span', {});
      const answer = el('div', {});
      parts.push(el('section', { class: 'card sr-answer' },
        el('div', { class: 'sr-head' }, el('h2', {}, 'Answer'), el('a', { class: 'btn ghost', href: link }, 'Open in Leaderboards →')),
        el('p', { class: 'sr-understood' }, el('span', { class: 'muted' }, 'I understood: '), el('span', { class: 'chip' }, P.leagueName), el('span', { class: 'chip' }, P.view === 'players' ? 'players' : 'teams'), statLabel, P.chips.map((c) => el('span', { class: 'chip' }, c))),
        answer, box));
      window.HTA_LEADERS.mount(box, { url: P.base + 'leaders.json', base: P.base, compact: true, limit: P.view === 'teams' ? 40 : 15, state: P.state,
        onReady: ({ list, cols, value, fmt, D }) => {
          const c = cols.find((x) => x[0] === P.state.sort); statLabel.replaceChildren(c ? el('span', { class: 'chip hot' }, 'sorted by ' + c[1] + (P.state.dir === 1 ? ' (lowest first)' : '')) : '');
          if (!c) return;
          const mode = { game: ' per game', tot: ' in total', p40: ' per 40 min', p100: ' per 100 poss.' }[P.state.mode] || '';
          const unit = c[2] === 'c' || c[2] === 's' ? mode : '';
          let x = null, i = -1;
          if (P.highlight) { i = list.findIndex((r) => r.team.code === P.highlight); x = list[i]; }
          else if (P.player && list.length >= 1) { i = 0; x = list[0]; }
          else if (list.length) { i = 0; x = list[0]; }
          if (!x) { answer.replaceChildren(el('p', { class: 'muted' }, P.state.pos && D && D.p.every((p) => !p[3]) ? `This league's data has no player positions, so "${P.state.pos.toLowerCase()}s" cannot be applied — ask again without it.` : 'No player or team matches these filters.')); return; }
          const v = value(x, c);
          answer.replaceChildren(el('p', { class: 'sr-direct' }, el('strong', {}, x.name), ': ', el('b', { class: 'sr-big' }, fmt(v, c)), ` ${c[1]}${unit}`,
            P.highlight ? el('span', { class: 'muted' }, ` — ${i + 1}${['th', 'st', 'nd', 'rd'][((i + 1) % 100 - 20) % 10] || ['th', 'st', 'nd', 'rd'][(i + 1) % 100] || 'th'} of ${list.length}`) : P.player ? el('span', { class: 'muted' }, ` in ${x.gp} game${x.gp === 1 ? '' : 's'}`) : el('span', { class: 'muted' }, ' — leads the list below'),
            x.gp != null && !P.player ? el('span', { class: 'muted small' }, ` (${x.gp} game${x.gp === 1 ? '' : 's'})`) : null));
        } })
        .then(() => { if (P.highlight) box.querySelectorAll('tbody tr').forEach((tr) => { const a = tr.querySelector('a'); if (a && a.getAttribute('href').endsWith(`team-${P.highlight}.html`)) tr.classList.add('sr-hl'); }); });
    }
    const list = (title, items, row) => (items.length ? el('section', { class: 'card sr-list' }, el('h3', {}, title), el('ul', {}, items.map(row))) : null);
    const lgName = (k) => (IDX.leagues.find((l) => l[0] === k) || [k, k])[1];
    parts.push(el('div', { class: 'sr-cols' },
      list('Players', T.players, (p) => el('li', {}, el('a', { href: p[3] }, p[0]), el('span', { class: 'muted small' }, ` ${p[1]} · ${lgName(p[4])}`))),
      list('Teams', T.teams, (t) => el('li', {}, el('a', { href: t[3] }, t[1]), el('span', { class: 'muted small' }, ' · ' + lgName(t[4])))),
      list('Pages', T.pages, (p) => el('li', {}, el('a', { href: p[1] }, p[0]), p[3] !== 'el' ? el('span', { class: 'muted small' }, ' · ' + lgName(p[3])) : null, p[2].length ? el('div', { class: 'muted small sr-sub' }, p[2].slice(0, 4).join(' · ')) : null))));
    if (!P.found && !T.pages.length && !T.players.length && !T.teams.length) parts.push(el('p', { class: 'muted' }, 'Nothing found. Try a stat (points, 3P%, rebounds, assists, turnovers, defensive rating…), a team, a player or a page name.'));
    out.replaceChildren(...parts.filter(Boolean));
  }
  fetch('search-index.json').then((r) => r.json()).then((d) => {
    IDX = d;
    const q0 = new URLSearchParams(location.search).get('q'); if (q0) { input.value = q0; run(); }
  }).catch((e) => { console.error(e); out.replaceChildren(el('p', { class: 'muted' }, 'Could not load the search index.')); });
})();
