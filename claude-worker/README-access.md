# Cloudflare Access 보호 버전 (준비만 됨 · 아직 배포 안 함)

본인 계정 1명만, 패스키/MFA 로그인 후에만 앱과 AI 첨삭 API가 열리도록 만든 구조입니다.
이 저장소는 아무것도 자동 배포하지 않습니다. 아래 단계 중 **배포·유료 설정·도메인·API 키 등록은 하기 전에 비용과 설정을 직접 확인**하세요.

## 무엇이 바뀌나

| | 지금 (`worker.js`) | Access 버전 (`worker-access.js`) |
|---|---|---|
| 앱 주소 | GitHub Pages (공개) | Worker 주소 하나 (Access 로그인 필요) |
| 신원 확인 | 64자리 접속 토큰 (새로고침마다 입력) | Cloudflare Access 로그인 + 패스키/MFA |
| 토큰 유출 시 | 토큰을 바꿀 때까지 누구나 호출 가능 | 훔칠 토큰 없음 (로그인 세션 필요) |
| API | 다른 출처 (CORS) | 같은 출처 `/api/*` |
| 호출 한도 | 분당 6 · 하루 100 · 월 3000 | 그대로 (같은 Durable Object 장부 유지) |

Worker는 모든 요청에서 `Cf-Access-Jwt-Assertion` JWT를 직접 검증합니다(서명 RS256, `iss`=팀 도메인, `aud`=앱 AUD 태그, 만료, `email`=OWNER_EMAIL).
Access 설정이 잘못되거나 꺼져도 JWT가 없으면 403을 돌려주고 Anthropic을 호출하지 않습니다(fail closed).
API는 같은 출처 요청만 받습니다(CSRF 방지). `AI_ENABLED=yes` 비밀값이 없으면 유료 호출을 하지 않습니다.

GitHub Pages 앱은 그대로 동작합니다(단어 학습은 서버 없이 가능). Access 버전으로 바꾸면 GitHub Pages에서는 AI 첨삭만 쓸 수 없게 됩니다.
학습 기록(localStorage)은 주소(출처)별로 따로 저장됩니다. 옮기려면 GitHub Pages 앱의 **설정 → 백업 저장** 후 새 주소에서 **백업 복원**을 하세요.

## 설정 순서

1. **계정 보안**: GitHub, Cloudflare, Anthropic 계정에 MFA를 켭니다.
2. **Zero Trust 팀 만들기** (Cloudflare 대시보드 → Zero Trust). 무료 플랜 가능 여부와 요금은 직접 확인하세요.
3. **로그인 방법**: 패스키를 쓸 수 있는 신원 공급자(예: 패스키를 켠 Google/GitHub 계정) 또는 One-time PIN을 추가합니다.
4. **독립 MFA 켜기**: Zero Trust → Settings → Authentication에서 Independent MFA를 켜고, 방법은 **보안 키·생체 인증(WebAuthn/패스키)** 만 허용합니다. 가능하면 *Use identity provider MFA*는 끄고, 인증 유지 시간은 짧게 둡니다.
5. **Worker에 Access 연결**: Workers & Pages → `oxford-claude-tutor` → Settings → Domains & Routes에서 workers.dev 주소의 Cloudflare Access를 켭니다(미리보기 URL 포함). 생성된 Access 애플리케이션을 엽니다.
6. **정책**: Allow 정책 하나만 — Include `Emails` = 본인 이메일 1개. Everyone/도메인 전체 같은 규칙은 넣지 않습니다. 정책의 MFA 설정은 4번 전역 설정을 따르게 합니다.
7. **값 채우기**: 애플리케이션의 *Application Audience (AUD) Tag*, 팀 도메인(`xxx.cloudflareaccess.com`), 본인 이메일을 비밀값으로 등록합니다. 공개 저장소에 이메일이 올라가지 않도록 `wrangler.access.toml`에는 적지 않습니다.
   ```sh
   npx wrangler@latest secret put TEAM_DOMAIN -c wrangler.access.toml
   npx wrangler@latest secret put POLICY_AUD -c wrangler.access.toml
   npx wrangler@latest secret put OWNER_EMAIL -c wrangler.access.toml
   ```
   세 값이 등록되기 전까지는 모든 요청이 403으로 막힙니다(fail closed). 그래서 9번 배포를 5번보다 먼저 해도 안전합니다.
8. **로컬 테스트 (무료, 네트워크 없음)**: `node claude-worker/test-access.mjs`
9. **배포 (확인 후 직접 실행)**: `claude-worker` 폴더에서
   ```sh
   npx wrangler@latest deploy -c wrangler.access.toml
   ```
   같은 Worker 이름·Durable Object를 쓰므로 기존 토큰 버전을 **대체**하고 호출 한도 장부는 유지됩니다.
   `ANTHROPIC_API_KEY`가 이미 등록돼 있으면 그대로 쓰입니다. 새로 등록하려면 `npx wrangler@latest secret put ANTHROPIC_API_KEY` 프롬프트에만 입력하세요(채팅·코드·깃허브에 절대 붙여 넣지 않기).
   토큰 방식의 `APP_ACCESS_TOKEN` 비밀값은 더 이상 쓰지 않으니 `npx wrangler@latest secret delete APP_ACCESS_TOKEN`으로 지워도 됩니다.
10. **확인**: 시크릿 창에서 Worker 주소 접속 → Access 로그인 화면이 나와야 정상. 다른 이메일로는 거부돼야 합니다. 로그인 후 설정 → *연결 확인 (무료)* 을 누르면 `/api/health`만 호출합니다(과금 없음).
11. **유료 호출 켜기**: 결제·사용 한도를 확인한 뒤 `npx wrangler@latest secret put AI_ENABLED` 에 `yes`.

## 비상 정지
- `npx wrangler@latest secret delete AI_ENABLED` (유료 호출 즉시 차단)
- Access 애플리케이션 정책에서 본인 이메일 제거 → 앱 전체 차단
- Anthropic 콘솔에서 전용 키 폐기

## 남는 위험
- 로그인된 기기·브라우저 확장 프로그램이 탈취되면 세션 동안 사용될 수 있습니다. 인증 유지 시간을 짧게 두세요.
- `REQUIRE_AMR`은 신원 공급자가 `amr` 값을 보낼 때만 씁니다. 독립 MFA는 Access가 로그인 단계에서 강제하므로 기본값(비움)을 권장합니다.
- 호출 한도는 요청 횟수 제한이지 정확한 금액 제한이 아닙니다. Anthropic 작업공간의 지출 한도도 함께 설정하세요.
