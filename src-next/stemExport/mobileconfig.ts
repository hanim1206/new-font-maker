/**
 * 아이폰 · 아이패드에 폰트를 앱 없이 넣는 설정 프로파일(.mobileconfig, Apple 기기 관리 `com.apple.font` 꾸러미).
 * 사파리에서 열면 「설정 › 프로파일 다운로드됨」에서 설치. 서명 없음 → 설치할 때 「확인 안 됨」이 한 번 뜬다.
 * 문서: https://developer.apple.com/documentation/devicemanagement/font
 */

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

function base64Of(bytes: ArrayBuffer): string {
  const u = new Uint8Array(bytes)
  let out = ''
  for (let i = 0; i < u.length; i += 0x8000) out += String.fromCharCode(...u.subarray(i, i + 0x8000))
  return btoa(out)
}

const uuid = () => (typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now().toString(16)}-${Math.random().toString(16).slice(2)}`).toUpperCase()

export interface FontProfileInput {
  /** 설정 화면에 보이는 이름(예: 줄기체 MDFQ 400) */
  displayName: string
  /** 폰트 파일 이름(예: Julgi-MDFQ-400.otf) */
  fileName: string
  bytes: ArrayBuffer
  /** 같은 폰트를 다시 넣으면 덮어쓰게 하는 고정 꼬리(값 4자 + 굵기) */
  key: string
}

export function fontProfile(input: FontProfileInput): string {
  const id = `com.hangulkangul.julgi.${input.key.replace(/[^A-Za-z0-9]/g, '')}`
  const data = base64Of(input.bytes).replace(/.{1,76}/g, (line) => `\t\t\t${line}\n`)
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
	<key>PayloadContent</key>
	<array>
		<dict>
			<key>Font</key>
			<data>
${data}			</data>
			<key>Name</key>
			<string>${esc(input.fileName)}</string>
			<key>PayloadIdentifier</key>
			<string>${id}.font</string>
			<key>PayloadType</key>
			<string>com.apple.font</string>
			<key>PayloadUUID</key>
			<string>${uuid()}</string>
			<key>PayloadVersion</key>
			<integer>1</integer>
		</dict>
	</array>
	<key>PayloadDescription</key>
	<string>${esc(`한글칸글 줄기 시험판에서 만든 폰트 ${input.displayName}`)}</string>
	<key>PayloadDisplayName</key>
	<string>${esc(input.displayName)}</string>
	<key>PayloadIdentifier</key>
	<string>${id}</string>
	<key>PayloadRemovalDisallowed</key>
	<false/>
	<key>PayloadType</key>
	<string>Configuration</string>
	<key>PayloadUUID</key>
	<string>${uuid()}</string>
	<key>PayloadVersion</key>
	<integer>1</integer>
</dict>
</plist>
`
}
