// Publica una versión: prueba, sube el código y la etiqueta a GitHub, espera a que GitHub cree el instalador y actualiza la web.
import { spawnSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { createInterface } from 'node:readline/promises'
import { fileURLToPath } from 'node:url'

const aqui = dirname(fileURLToPath(import.meta.url)); const gente = dirname(aqui); const raiz = dirname(gente); const web = join(gente, 'web')
const lee = (f) => JSON.parse(readFileSync(f, 'utf8')); const guarda = (f, v) => writeFileSync(f, JSON.stringify(v, null, 2) + '\n')
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)
const nov = join(aqui, 'novedades.json'); const pkgF = join(raiz, 'package.json'); const lockF = join(raiz, 'package-lock.json')
const nombre = (v) => `QuantumDesk-Community-Setup-${v}.exe`; const espera = (ms) => new Promise((r) => setTimeout(r, ms))
const conf = () => { const c = lee(join(aqui, 'config.json')); if (!/^[\w-]+\/[\w.-]+$/.test(c.repo) || new URL(c.sitio).protocol !== 'https:') throw new Error('Revisa herramientas/config.json.'); return { repo: c.repo, sitio: new URL(c.sitio).origin + '/', google: String(c.google || '') } }
function corre(exe, args, msg) { const r = spawnSync(exe, args, { cwd: raiz, stdio: 'inherit' }); if (r.status !== 0) throw new Error(msg) }
const node = (rel, ...a) => corre(process.execPath, [join(raiz, 'node_modules', rel), ...a], `Falló ${rel}. No se ha publicado nada.`)
const git = (...a) => corre('git', a, `Falló git ${a[0]}.`)

/** Tamaño y huella del instalador tal y como los publica GitHub. */
async function instalador(version, minutos = 0) {
  const { repo } = conf(); const fin = Date.now() + minutos * 60000
  for (;;) {
    const r = await fetch(`https://api.github.com/repos/${repo}/releases/tags/v${version}`, { headers: { 'User-Agent': 'quantum-desk' } }).catch(() => null)
    if (r?.ok) { const a = (await r.json()).assets?.find((x) => x.name === nombre(version) && x.state === 'uploaded'); const sha = /^sha256:([0-9a-f]{64})$/.exec(a?.digest ?? '')?.[1]; if (sha) return { sha: sha.toUpperCase(), mb: Math.round(a.size / 1e6) } }
    if (Date.now() >= fin) throw new Error(`GitHub aún no tiene el instalador ${version}. Mira https://github.com/${repo}/actions`)
    await espera(60000)
  }
}

export async function rehacerWeb(minutos = 0) {
  const { repo, sitio, google } = conf(); const lista = lee(nov); if (!lista.length) throw new Error('Aún no hay ninguna versión.'); const { version, fecha } = lista[0]; if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error('Versión no válida.')
  const archivo = nombre(version); const { sha, mb } = await instalador(version, minutos); const url = `https://github.com/${repo}/releases/download/v${version}/${archivo}`
  const robots = [...readFileSync(join(raiz, 'src/shared/robots.ts'), 'utf8').matchAll(/^\s+r\(\d+, '[^']*', '([^']*)',.*, '([^']*)'\),?$/gm)]; if (robots.length !== 11) throw new Error('No encuentro los 11 robots.')
  const d = {
    VERSION: esc(version), MB: String(mb), URL: esc(url), ARCHIVO: esc(archivo), SHA: sha, SITIO: esc(sitio), REPO: esc(`https://github.com/${repo}`),
    GOOGLE: google ? `<meta name="google-site-verification" content="${esc(google)}">` : '',
    ROBOTS: robots.map((r) => `<li><h3>${esc(r[1])}</h3><p>${esc(r[2])}</p></li>`).join(''),
    NOVEDADES: lista.map((n) => `<h3>Versión ${esc(n.version)} <time datetime="${esc(n.fecha)}">${esc(n.fecha.split('-').reverse().join('/'))}</time></h3><ul>${n.cambios.map((c) => `<li>${esc(c)}</li>`).join('')}</ul>`).join('')
  }
  writeFileSync(join(web, 'index.html'), readFileSync(join(aqui, 'plantilla.html'), 'utf8').replace(/\{\{([A-Z]+)\}\}/g, (_, k) => { if (!(k in d)) throw new Error(`Falta ${k}`); return d[k] }))
  writeFileSync(join(web, 'robots.txt'), `User-agent: *\nAllow: /\nSitemap: ${sitio}sitemap.xml\n`)
  writeFileSync(join(web, 'sitemap.xml'), `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>${esc(sitio)}</loc><lastmod>${esc(fecha)}</lastmod></url></urlset>\n`)
  guarda(join(web, 'version.json'), { version, archivo, url, sha256: sha }); return { version, sha, mb }
}

async function publicar() {
  const antes = [pkgF, lockF, nov].map((f) => [f, readFileSync(f)]); const rl = createInterface({ input: process.stdin, output: process.stdout })
  const v = lee(pkgF).version.split('.').map(Number); const propuesta = `${v[0]}.${v[1]}.${v[2] + 1}`
  const version = (await rl.question(`Versión nueva [${propuesta}]: `)).trim() || propuesta; if (!/^\d{1,4}\.\d{1,4}\.\d{1,4}$/.test(version)) throw new Error('Escribe una versión como 0.2.7.')
  const nueva = version.split('.').map(Number); const ultima = (lee(nov)[0]?.version ?? '0.0.0').split('.').map(Number); const k = nueva.findIndex((x, i) => x !== ultima[i]); if (k < 0 || nueva[k] < ultima[k]) throw new Error(`Debe ser mayor que la última publicada (${ultima.join('.')}).`)
  const cambios = (await rl.question('¿Qué ha cambiado? (separa con ;): ')).split(';').map((x) => x.trim()).filter(Boolean); if (!cambios.length) throw new Error('Escribe al menos un cambio.')
  let hecho = false
  try {
    guarda(pkgF, { ...lee(pkgF), version }); const lock = lee(lockF); lock.version = version; if (lock.packages?.['']) lock.packages[''].version = version; guarda(lockF, lock)
    const d = new Date(); guarda(nov, [{ version, fecha: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`, cambios }, ...lee(nov)])
    node('typescript/bin/tsc', '--noEmit'); node('eslint/bin/eslint.js', 'src', 'tests'); node('vitest/vitest.mjs', 'run')
    git('add', '-A'); console.log('\nEsto es lo que se hará PÚBLICO en GitHub:'); git('status', '--short')
    if (!/^s[ií]$/i.test((await rl.question('\n¿Lo publico? Escribe SÍ: ')).trim())) throw new Error('Cancelado. No se ha publicado nada.'); rl.close()
    git('commit', '-m', `Versión ${version}`); hecho = true; git('tag', `v${version}`); git('push', 'origin', 'main', `v${version}`)
  } catch (e) { rl.close(); if (!hecho) for (const [f, b] of antes) writeFileSync(f, b); throw e }
  console.log('\nGitHub está creando el instalador. Tarda unos 10 minutos; no cierres esta ventana.')
  const r = await rehacerWeb(40); git('add', 'app para gente/web'); git('commit', '-m', `Web: versión ${version}`); git('push', 'origin', 'main'); console.log(`\nPublicada la versión ${r.version} (${r.mb} MB). La web se actualiza en un par de minutos: ${conf().sitio}`)
}
try { if (process.argv[2] === 'web') console.log('Web rehecha:', await rehacerWeb(+process.argv[3] || 0)); else await publicar() } catch (e) { console.error(`\n${e.message}`); process.exitCode = 1 }
