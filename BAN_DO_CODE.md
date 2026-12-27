# Bản đồ code API Monitor

Dùng khi demo: thầy hỏi tới đâu, tìm dòng tương ứng rồi mở file. Đặt file này ở thư mục gốc project, mở trong VS Code, giữ `Ctrl` và bấm vào đường dẫn là file mở ra.

**Ba phím cần nhớ trong VS Code**

- `Ctrl+P`: gõ tên file để mở. Gõ `Ctrl+P` rồi `ssrf` là ra `ssrfGuard.js`.
- `Ctrl+Shift+O`: nhảy tới một hàm trong file đang mở.
- `Ctrl+Shift+F`: tìm một đoạn chữ trong toàn bộ project.

## 1. Hiểu cấu trúc trong một phút

Mọi chức năng đi theo cùng một đường:

```
Trang (pages) → gọi API (frontend/services) → route → controller → service → Prisma → PostgreSQL
```

| Thư mục | Chứa gì |
|---|---|
| `backend/src/routes` | Địa chỉ API, kiểm tra đăng nhập, giới hạn số lần gọi |
| `backend/src/controllers` | Đọc request, gọi service, trả JSON |
| `backend/src/validators` | Kiểm tra dữ liệu đầu vào bằng Zod |
| `backend/src/services` | Nghiệp vụ và truy vấn cơ sở dữ liệu |
| `backend/src/lib` | Luật thuần và công cụ dùng chung: SSRF, mã hóa, mock, contract |
| `backend/src/jobs` | Tiến trình chạy nền: Monitor, Collection, Telegram, Push, dọn dữ liệu |
| `backend/src/middleware` | Xác thực, chặn origin lạ, giới hạn lượt chạy, xử lý lỗi |
| `frontend/src/pages` | Mỗi file là một màn hình |
| `frontend/src/components` | Thành phần nhỏ dùng trong các trang |
| `frontend/src/services` | Hàm gọi API phía giao diện |

Các module làm sau (Collection, Scenario, Contract, Mock, Environment, Telegram, đăng nhập Google/GitHub) viết phần controller ngay trong file route, nên không có file controller riêng.

**Điểm bắt đầu**

- Backend khởi động: [server.js](backend/src/server.js), hàm `boot`: kiểm tra database, mở cổng, rồi mới bật các tiến trình nền.
- Danh sách toàn bộ API: [app.js](backend/src/app.js).
- Danh sách toàn bộ trang: [App.jsx](frontend/src/App.jsx).
- Menu bên trái: [navigation.js](frontend/src/config/navigation.js).
- Cấu trúc bảng: [schema.prisma](backend/prisma/schema.prisma).

## 2. Chức năng nào nằm ở file nào

| Chức năng | Màn hình | Route | File xử lý chính | Bảng |
|---|---|---|---|---|
| Đăng ký, đăng nhập | [Login](frontend/src/pages/Login.jsx), [Register](frontend/src/pages/Register.jsx) | [auth](backend/src/routes/auth.routes.js) | [auth.service](backend/src/services/auth.service.js), [session.service](backend/src/services/session.service.js) | User, AuthSession |
| Google, GitHub | [AuthComplete](frontend/src/pages/AuthComplete.jsx), [AccountSettings](frontend/src/pages/AccountSettings.jsx) | [socialAuth](backend/src/routes/socialAuth.routes.js) | [socialAuth.service](backend/src/services/socialAuth.service.js) | SocialAccount, SocialOauthAttempt |
| Workspace | [Workspaces](frontend/src/pages/Workspaces.jsx) | [workspace](backend/src/routes/workspace.routes.js) | [workspace.service](backend/src/services/workspace.service.js) | Workspace |
| Project | [WorkspaceProjects](frontend/src/pages/WorkspaceProjects.jsx) | [project](backend/src/routes/project.routes.js) | [project.service](backend/src/services/project.service.js) | Project |
| Danh sách Request | [Requests](frontend/src/pages/Requests.jsx) | [requestCatalog](backend/src/routes/requestCatalog.routes.js) | [requestCatalog.service](backend/src/services/requestCatalog.service.js) | ApiRequest |
| Request Studio, nút Send | [RequestStudio](frontend/src/pages/RequestStudio.jsx) | [request](backend/src/routes/request.routes.js) | [execution.service](backend/src/services/execution.service.js) | RequestExecution |
| Assertion | [AssertionPanel](frontend/src/components/requests/AssertionPanel.jsx) | [request](backend/src/routes/request.routes.js) | [assertion.service](backend/src/services/assertion.service.js) | RequestAssertion |
| Environment | [Environments](frontend/src/pages/Environments.jsx) | [environments](backend/src/routes/environments.routes.js) | [environment.service](backend/src/services/environment.service.js) | ApiEnvironment, ApiEnvironmentVariable |
| Collection | [TestingCenter](frontend/src/pages/TestingCenter.jsx) | [testing](backend/src/routes/testing.routes.js) | [testingCollection.service](backend/src/services/testingCollection.service.js), [testingRunner](backend/src/jobs/testingRunner.js) | TestCollection, TestRun, TestRunStep |
| Scenario, baseline | [Scenarios](frontend/src/pages/Scenarios.jsx) | [scenarios](backend/src/routes/scenarios.routes.js) | [scenarios.service](backend/src/services/scenarios.service.js), [scenarioRules](backend/src/lib/scenarioRules.js) | TestScenario, TestScenarioRun, TestScenarioIteration |
| Mock Server | [MockServers](frontend/src/pages/MockServers.jsx) | [mockServers](backend/src/routes/mockServers.routes.js) | [mockServers.service](backend/src/services/mockServers.service.js), [mockEngine](backend/src/lib/mockEngine.js) | MockServer, MockEndpoint, MockRequestLog |
| Contract | [Contracts](frontend/src/pages/Contracts.jsx) | [contracts](backend/src/routes/contracts.routes.js) | [contract.service](backend/src/services/contract.service.js), [contractRules](backend/src/lib/contractRules.js) | ApiContract, ApiContractBinding, ApiContractCheck |
| Monitor | [Monitors](frontend/src/pages/Monitors.jsx), [MonitorDetail](frontend/src/pages/MonitorDetail.jsx) | [monitor](backend/src/routes/monitor.routes.js) | [monitorScheduler](backend/src/jobs/monitorScheduler.js), [monitorRunner.service](backend/src/services/monitorRunner.service.js) | Monitor, MonitorCheck |
| Sự cố | [Incidents](frontend/src/pages/Incidents.jsx), [IncidentDetail](frontend/src/pages/IncidentDetail.jsx) | [incident](backend/src/routes/incident.routes.js) | [incident.service](backend/src/services/incident.service.js), [incidentTransition](backend/src/lib/incidentTransition.js) | Incident |
| Thông báo trong web | [Notifications](frontend/src/pages/Notifications.jsx) | [notification](backend/src/routes/notification.routes.js) | [notification.service](backend/src/services/notification.service.js) | Notification |
| Web Push | [PushSettings](frontend/src/components/push/PushSettings.jsx) | [push](backend/src/routes/push.routes.js) | [pushDelivery](backend/src/jobs/pushDelivery.js), [push-sw.js](frontend/public/push-sw.js) | PushSubscription, PushDelivery |
| Telegram | [TelegramSettings](frontend/src/components/notifications/TelegramSettings.jsx) | [telegram](backend/src/routes/telegram.routes.js) | [telegramAlerts.service](backend/src/services/telegramAlerts.service.js), [telegramWorker](backend/src/jobs/telegramWorker.js) | TelegramConnection, TelegramDelivery |
| Dashboard | [Dashboard](frontend/src/pages/Dashboard.jsx) | [analytics](backend/src/routes/analytics.routes.js) | [analytics.service](backend/src/services/analytics.service.js) | MonitorCheck, Incident |
| Báo cáo, xuất PDF/CSV | [Reports](frontend/src/pages/Reports.jsx) | [reports](backend/src/routes/reports.routes.js) | [reports.service](backend/src/services/reports.service.js), [reportsExport](frontend/src/services/reportsExport.js) | TestRun |
| Trợ lý AI | [WorkspaceAiAssistant](frontend/src/components/ai/WorkspaceAiAssistant.jsx) | [aiWorkspace](backend/src/routes/aiWorkspace.routes.js) | [aiWorkspace.service](backend/src/services/aiWorkspace.service.js), [geminiClient](backend/src/lib/geminiClient.js) | không tự lưu |

## 3. Bốn luồng nên thuộc

### Bấm Send thì chuyện gì xảy ra

1. [RequestStudio.jsx](frontend/src/pages/RequestStudio.jsx), hàm `execute`.
2. [request.routes.js](backend/src/routes/request.routes.js): route `/:requestId/execute`, có `executionRateLimit` (20 lần mỗi phút).
3. [execution.service.js](backend/src/services/execution.service.js), hàm `executeSavedRequest`: kiểm tra chủ sở hữu, giải mã request, chặn địa chỉ nội bộ, gửi HTTP hoặc gọi Mock.
4. [assertion.service.js](backend/src/services/assertion.service.js), hàm `evaluateAssertions`: tính PASS/FAIL.
5. Kiểm tra contract nếu request có gắn, rồi lưu `RequestExecution` với `responseBody: null`.

### Monitor phát hiện API chết

1. [monitorScheduler.js](backend/src/jobs/monitorScheduler.js), hàm `schedulerTick`: cứ 5 giây tìm Monitor đến hạn, dời lịch trước rồi mới chạy để không chạy trùng.
2. [monitorRunner.service.js](backend/src/services/monitorRunner.service.js), hàm `runClaimedMonitor`: gửi request và chấm assertion.
3. [monitorRules.js](backend/src/lib/monitorRules.js), hàm `stateAfterCheck`: đếm số lần lỗi liên tiếp, đủ ngưỡng thì chuyển DOWN.
4. `writeMonitorCheck` trong `monitorRunner.service.js`: lưu kết quả, mở hoặc đóng sự cố, tạo thông báo trong cùng một transaction.
5. [telegramWorker.js](backend/src/jobs/telegramWorker.js) và [pushDelivery.js](backend/src/jobs/pushDelivery.js) lấy việc từ hàng đợi rồi gửi đi.

### Chạy Collection

1. [testingCollection.service.js](backend/src/services/testingCollection.service.js), hàm `createRun`: tạo lượt chạy và các bước.
2. [testingRunner.js](backend/src/jobs/testingRunner.js), hàm `testingTick` rồi `processRun`: chạy từng bước theo thứ tự.
3. [workflowEngine.js](backend/src/services/workflowEngine.js), hàm `executeWorkflowStep`: điều kiện, chờ, thử lại.
4. [workflowVariables.js](backend/src/services/workflowVariables.js), hàm `extractJson` và `resolveRequest`: lấy biến từ bước trước, thay vào bước sau.

### Đăng nhập

1. [auth.controller.js](backend/src/controllers/auth.controller.js), hàm `login`.
2. [auth.service.js](backend/src/services/auth.service.js), hàm `loginUser`: so mật khẩu bằng Argon2.
3. [session.service.js](backend/src/services/session.service.js), hàm `createSession`: cấp access token và refresh token.
4. Token hết hạn: [apiClient.js](frontend/src/services/apiClient.js) tự làm mới một lần, backend đổi refresh token ở `rotateSession`.

## 4. Thầy hỏi, mở file này

| Câu hỏi | Mở file, tìm | Ý chính để trả lời |
|---|---|---|
| Mật khẩu lưu thế nào? | [auth.service.js](backend/src/services/auth.service.js), `argon2` | Chỉ lưu chuỗi băm Argon2id, không lưu mật khẩu |
| Vì sao băm cả khi email không tồn tại? | [auth.service.js](backend/src/services/auth.service.js), `DUMMY_HASH` | Để thời gian trả lời như nhau, không lộ email nào có tài khoản |
| JWT kiểm tra ở đâu? | [auth.middleware.js](backend/src/middleware/auth.middleware.js), `requireAuth` | Mọi route nghiệp vụ đi qua đây, lấy `req.user.id` từ token |
| Refresh token để ở đâu? | [refreshToken.js](backend/src/utils/refreshToken.js), `setRefreshCookie` | Cookie HttpOnly, JavaScript trên trang không đọc được |
| Người khác có xem được dữ liệu của em không? | [ownershipScopes.js](backend/src/lib/ownershipScopes.js) | Truy vấn luôn kèm điều kiện chủ sở hữu; không phải của mình thì trả 404 |
| Chặn SSRF thế nào? | [ssrfGuard.js](backend/src/lib/ssrfGuard.js), `validateTargetUrl` và `resolvePublicAddresses` | Chỉ cho cổng 80/443, chặn IP nội bộ, kiểm tra lại IP sau khi phân giải tên miền |
| Gửi HTTP ở đâu, có timeout không? | [safeHttpClient.js](backend/src/lib/safeHttpClient.js), `safeHttpRequest` | 10 giây khi bấm Send, response tối đa 1 MB; Monitor dùng timeout riêng |
| Header, token của API đích có lộ không? | [secretsVault.js](backend/src/lib/secretsVault.js) | URL, header, body được mã hóa trước khi lưu |
| Biến bí mật trong Environment? | [environmentCrypto.js](backend/src/services/environmentCrypto.js), `encryptVariable` | Mã hóa bằng khóa riêng, chỉ giải mã lúc chạy |
| Vì sao không hiện response body? | [responseSanitizer.js](backend/src/lib/responseSanitizer.js) | Body có thể chứa dữ liệu riêng; muốn kiểm tra thì dùng assertion theo JSON path |
| Sao một lần lỗi chưa báo động? | [monitorRules.js](backend/src/lib/monitorRules.js), `stateAfterCheck` | Phải lỗi liên tiếp đủ ngưỡng, tránh báo động giả |
| API lỗi mãi có tạo nhiều sự cố không? | [monitorRunner.service.js](backend/src/services/monitorRunner.service.js), `alreadyOpen` | Không. Kiểm tra sự cố đang mở, database cũng có ràng buộc duy nhất |
| Nhiều Monitor cùng lúc thì sao? | [monitorScheduler.js](backend/src/jobs/monitorScheduler.js), `MAX_WORKERS_PER_USER` | Tối đa 4 lượt cùng lúc, mỗi tài khoản tối đa 3 |
| Hai người tạo cùng lúc có vượt hạn mức không? | [transaction.js](backend/src/lib/transaction.js), `withSerializableTransaction` | Đếm và tạo nằm trong một transaction Serializable, xung đột thì thử lại |
| Server tắt giữa lúc đang chạy test? | [testingRunner.js](backend/src/jobs/testingRunner.js), `recoverInterruptedTestRuns` | Đánh dấu FAILED, không tự chạy lại vì có thể gửi trùng POST/DELETE |
| Sửa Request khi Collection đang chạy? | [testingRunner.js](backend/src/jobs/testingRunner.js), `REQUEST_CHANGED` | Bước đó dừng, tránh kết quả lẫn hai cấu hình |
| Mock hoạt động ra sao? | [mockEngine.js](backend/src/lib/mockEngine.js), `chooseEndpoint` | Xử lý ngay trong backend, không gửi ra mạng |
| So sánh hai bản OpenAPI ở đâu? | [contractRules.js](backend/src/lib/contractRules.js), `compareContracts` | Duyệt hai schema, phân loại thay đổi phá vỡ tương thích |
| Baseline so sánh thế nào? | [scenarioRules.js](backend/src/lib/scenarioRules.js), `baselineDiff` | So từng bước với lượt chạy chuẩn, tách lỗi mới và lỗi đã khắc phục |
| Biểu đồ Dashboard tính ở đâu? | [analytics.service.js](backend/src/services/analytics.service.js), `analyticsTrends` | Gộp lượt kiểm tra theo giờ, 6 giờ hoặc ngày bằng SQL |
| Sao có `AT TIME ZONE` trong SQL? | [analytics.service.js](backend/src/services/analytics.service.js), `AT TIME ZONE` | Bù độ lệch múi giờ giữa thư viện kết nối và PostgreSQL |
| Mỗi người nhận đúng Telegram của mình? | [telegramAlerts.service.js](backend/src/services/telegramAlerts.service.js), `consumeLink` | Liên kết bằng mã dùng một lần, hạn 10 phút, mỗi Chat ID thuộc một tài khoản |
| Đăng nhập Google chống giả mạo thế nào? | [socialAuth.routes.js](backend/src/routes/socialAuth.routes.js), `pkceChallenge` | Dùng state và PKCE; lượt đăng nhập hết hạn sau 10 phút |
| AI có tự sửa dữ liệu không? | [aiWorkspaceRules.js](backend/src/lib/aiWorkspaceRules.js), `normalizeAiWorkspaceProposal` | Không. Kết quả được kiểm tra, người dùng xem trước rồi mới lưu |
| Lỗi trả về xử lý ở đâu? | [error.middleware.js](backend/src/middleware/error.middleware.js), `errorHandler` | Một chỗ duy nhất, không lộ chi tiết lỗi nội bộ |
| Có test không? | [backend/test](backend/test), chạy `npm test` trong `backend` | Chạy trực tiếp cho thầy xem |

**Câu dễ trả lời nhầm:** Contract chỉ được kiểm tra khi bấm Send và khi chạy Collection/Scenario. Monitor chỉ dùng assertion, không kiểm tra contract.

## 5. Chuẩn bị trước giờ demo

Mở sẵn 6 tab theo thứ tự: `app.js`, `execution.service.js`, `ssrfGuard.js`, `monitorScheduler.js`, `monitorRunner.service.js`, `schema.prisma`. Sáu file này trả lời được phần lớn câu hỏi về luồng chính, bảo mật và cơ sở dữ liệu.

Không mở file `.env` khi đang chiếu màn hình vì trong đó có khóa thật.
