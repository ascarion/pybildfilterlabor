// Einfacher zeilenbasierter Diff (längste gemeinsame Teilfolge)

/**
 * @param {string[]} alt
 * @param {string[]} neu
 * @returns {{art: 'gleich'|'weg'|'neu', text: string, alt?: number, neu?: number}[]}
 *          alt/neu: Zeilennummern (1-basiert) in der jeweiligen Fassung
 */
export function zeilenDiff(alt, neu) {
  // Gemeinsamen Anfang und Ende abschneiden: macht die Tabelle meist winzig
  let anfang = 0;
  while (anfang < alt.length && anfang < neu.length && alt[anfang] === neu[anfang]) anfang++;
  let ende = 0;
  while (ende < alt.length - anfang && ende < neu.length - anfang
    && alt[alt.length - 1 - ende] === neu[neu.length - 1 - ende]) ende++;

  const a = alt.slice(anfang, alt.length - ende);
  const b = neu.slice(anfang, neu.length - ende);
  const n = a.length;
  const m = b.length;

  // lcs[i][j] = Länge der LCS von a[i..] und b[j..], flach gespeichert
  const lcs = new Uint32Array((n + 1) * (m + 1));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      lcs[i * (m + 1) + j] = a[i] === b[j]
        ? lcs[(i + 1) * (m + 1) + j + 1] + 1
        : Math.max(lcs[(i + 1) * (m + 1) + j], lcs[i * (m + 1) + j + 1]);
    }
  }

  const schritte = [];
  for (let k = 0; k < anfang; k++) schritte.push({ art: 'gleich', text: alt[k], alt: k + 1, neu: k + 1 });
  let i = 0;
  let j = 0;
  while (i < n || j < m) {
    if (i < n && j < m && a[i] === b[j]) {
      schritte.push({ art: 'gleich', text: a[i], alt: anfang + i + 1, neu: anfang + j + 1 });
      i++;
      j++;
    } else if (i < n && (j === m || lcs[(i + 1) * (m + 1) + j] >= lcs[i * (m + 1) + j + 1])) {
      // bei Gleichstand zuerst die entfernte, dann die neue Zeile
      schritte.push({ art: 'weg', text: a[i], alt: anfang + i + 1 });
      i++;
    } else {
      schritte.push({ art: 'neu', text: b[j], neu: anfang + j + 1 });
      j++;
    }
  }
  for (let k = ende; k > 0; k--) {
    schritte.push({ art: 'gleich', text: alt[alt.length - k], alt: alt.length - k + 1, neu: neu.length - k + 1 });
  }
  return schritte;
}
