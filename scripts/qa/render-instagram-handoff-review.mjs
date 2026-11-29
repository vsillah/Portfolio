import { createHash } from 'node:crypto'
import { readFile, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import sharp from 'sharp'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const source = path.join(root, 'public/review-assets/social-content/instagram-handoff-readiness/handoff-receipt-source.svg')
const output = path.join(root, 'public/review-assets/social-content/instagram-handoff-readiness/handoff-receipt.png')
const logoSource = path.join(root, 'public/amadutown-logo-upscaled.png')
const logoWidth = 80
const logoLeft = 892
const logoTop = 1176

const logoBytes = await readFile(logoSource)
const logoMeta = await sharp(logoBytes).metadata()
if (logoMeta.width !== 2048 || logoMeta.height !== 2556 || !logoMeta.hasAlpha) {
  throw new Error('AmaduTown logo dimensions or transparency changed; review the composition before rendering.')
}

const logo = await sharp(logoBytes).resize({ width: logoWidth, withoutEnlargement: true }).png().toBuffer()
const resizedMeta = await sharp(logo).metadata()
const naturalHeight = Math.round(logoWidth * logoMeta.height / logoMeta.width)
if (resizedMeta.width !== logoWidth || resizedMeta.height !== naturalHeight) {
  throw new Error('Logo aspect ratio changed during render.')
}
if (logoLeft + resizedMeta.width > 982 || logoTop + resizedMeta.height > 1276) {
  throw new Error('Logo exceeds the footer safe area.')
}

const slide = await sharp(await readFile(source)).png().composite([{ input: logo, left: logoLeft, top: logoTop }]).png({ compressionLevel: 9 }).toBuffer()
const slideMeta = await sharp(slide).metadata()
if (slideMeta.width !== 1080 || slideMeta.height !== 1350) throw new Error('Instagram slide must be 1080×1350.')
await writeFile(output, slide)
const hash = (bytes) => `sha256:${createHash('sha256').update(bytes).digest('hex')}`
process.stdout.write(JSON.stringify({ output, asset_sha256: hash(slide), logo_sha256: hash(logoBytes), logo_source_size: [logoMeta.width, logoMeta.height], logo_render_size: [resizedMeta.width, resizedMeta.height] }) + '\n')
