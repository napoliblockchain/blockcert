import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import * as pdfLib from 'pdf-lib'
import { encode } from 'uqr'
import { describe, expect, it } from 'vitest'
import { buildAttestationPdf } from '../public/js/attestation.js'
import { it as italian } from '../src/i18n/it'

/** PDF attestation (SIP-013): real PDF built with the browser module, text checked with poppler. */

function hasTool(name: string): boolean {
  try {
    execFileSync('which', [name], { stdio: 'ignore' })
    return true
  } catch {
    return false
  }
}
const poppler = hasTool('pdftotext') && hasTool('pdfinfo')

const english = {
  title: 'Blockchain certification attestation',
  subtitle: 'Proof of existence and integrity of a document',
  sectionDocument: 'Document',
  documentTitle: 'Title',
  documentType: 'Document type',
  fingerprint: 'SHA-256 fingerprint',
  sectionCertification: 'Certification',
  certifiedAt: 'Date and time (block)',
  certificationId: 'Certification number',
  certifier: 'Certifying wallet',
  sectionBlockchain: 'Blockchain record',
  network: 'Network',
  contract: 'Certification contract',
  transaction: 'Transaction',
  block: 'Block',
  verifyTitle: 'How to verify',
  verifySteps:
    'Scan the QR code or open the link, choose the original file and press Verify. The fingerprint is calculated on your device and compared with the blockchain.',
  noteTitle: 'What this attestation certifies',
  noteText:
    'This attestation certifies that the document with the fingerprint above existed, unchanged, at the date and time of the block, and that it was registered by the wallet shown. The proof is the blockchain record: always verify it with the link.',
  generatedOn: 'Generated on {date} by BlockCert.',
  fileName: 'blockcert-attestation',
}
const italianLabels = Object.fromEntries(Object.entries(english).map(([key, value]) => [key, italian[value] ?? value]))

const data = {
  requestId: 18,
  title: 'debussy_Arabesque_1-a4',
  documentType: 'Generic',
  documentHash: '5f2fb9087b45d6a030b1827a21dcd1816d24fec6833afff8183bafbee95e72a0',
  walletAddress: '0xb7e30b50fe19489fdc1718aa11f8172ccb68139e',
  chainId: 'eip155:2118',
  chainName: 'TTS POA',
  numericChainId: 2118,
  contractAddress: '0x3c2193bcb75e56eeab984fcb61d205bda15986b6',
  txHash: '0x2466ec8108fbbbead8391b82285ad06618e7fc7e19ac29072d7d3eb4eb2e29ec',
  blockNumber: 943881,
  certifiedAt: 1_796_072_400,
  certificationId: '16',
  verifyUrl: 'https://blockcert.local/verify?chain=eip155%3A2118&tx=0x2466ec8108fbbbead8391b82285ad06618e7fc7e19ac29072d7d3eb4eb2e29ec',
  explorerUrl: 'https://explorer.local/tx/0x2466',
}

async function render(labels: Record<string, string>, locale: string, overrides: Partial<typeof data> = {}) {
  const logoPng = readFileSync('public/img/icons/icon-96.png')
  const result = await buildAttestationPdf(
    { data: { ...data, ...overrides }, labels, locale },
    { pdfLib, encode, logoPng, now: new Date('2026-11-30T22:30:00Z') },
  )
  const dir = mkdtempSync(join(tmpdir(), 'blockcert-attestation-'))
  const file = join(dir, result.fileName)
  writeFileSync(file, result.bytes)
  return { ...result, file }
}

const pdfText = (file: string) => execFileSync('pdftotext', ['-layout', file, '-'], { encoding: 'utf8' })
const pdfInfo = (file: string) => execFileSync('pdfinfo', [file], { encoding: 'utf8' })

describe.runIf(poppler)('PDF attestation', () => {
  it('contains the data and the English texts, on one A4 page', async () => {
    const { file, fileName } = await render(english, 'en')
    const info = pdfInfo(file)
    expect(info).toMatch(/Pages:\s+1/)
    expect(info).toMatch(/Page size:\s+595\.28 x 841\.89/)
    expect(info).toMatch(/Title:\s+Blockchain certification attestation #16/)
    expect(fileName).toBe('blockcert-attestation-16.pdf')
    const text = pdfText(file).replace(/\s+/g, ' ')
    for (const expected of ['Blockchain certification attestation', 'debussy_Arabesque_1-a4', 'Certification number', '2026-11-30 21:00:00 UTC', '943881', 'The proof is the blockchain record: always verify it with the link.', 'Generated on 2026-11-30 22:30:00 UTC by BlockCert.']) {
      expect(text).toContain(expected)
    }
    // Hashes and addresses fit on one line (no wrapping of a single character)
    for (const value of [data.documentHash, data.walletAddress, data.contractAddress, data.txHash]) {
      expect(text).toContain(value)
    }
  })

  it('follows the interface language (Italian, with accents)', async () => {
    const { file, fileName } = await render(italianLabels, 'it')
    expect(fileName).toBe('blockcert-attestato-16.pdf')
    const text = pdfText(file).replace(/\s+/g, ' ')
    expect(text).toContain('Attestato di certificazione su blockchain')
    expect(text).toContain('COSA ATTESTA QUESTO DOCUMENTO')
    expect(text).toContain("è stato registrato dal wallet indicato")
    expect(text).toContain('Generato il 2026-11-30 22:30:00 UTC da BlockCert.')
  })

  it('does not fail on characters outside the PDF standard fonts', async () => {
    const { file } = await render(english, 'en', { title: 'Contratto 合同 ✅ firmato' })
    const text = pdfText(file)
    expect(text).toContain('Contratto ?? ? firmato')
  })

  it('keeps one page with the longest allowed title', async () => {
    const { file } = await render(english, 'en', { title: 'Very long document title '.repeat(10).slice(0, 255) })
    expect(pdfInfo(file)).toMatch(/Pages:\s+1/)
  })

  it('encodes the verification link in the QR code', async () => {
    const encoded: string[] = []
    const spy = (text: string, options: unknown) => {
      encoded.push(text)
      return encode(text, options as Parameters<typeof encode>[1])
    }
    await buildAttestationPdf({ data, labels: english, locale: 'en' }, { pdfLib, encode: spy })
    expect(encoded).toEqual([data.verifyUrl])
  })
})
