# Architectural Rules — Last Tank Standing (3D Isometric Auto-Shooter)

Tài liệu này định nghĩa các **luật kiến trúc bắt buộc** cho toàn bộ dự án. Mọi tính năng mới, chỉnh sửa gameplay hoặc giai đoạn thay thế 3D Asset (`.glb`) đều phải tuân thủ tuyệt đối các quy tắc sau để đảm bảo Logic gameplay không bao giờ phải viết lại khi lắp đồ họa thật.

---

## 1. Tách biệt tuyệt đối Logic và Visual (Decoupled Architecture)

- **Các file `*Logic.ts` (`PlayerLogic.ts`, `EnemyLogic.ts`, `ProjectileLogic.ts`) và các hệ thống lõi thuần toán học (`InputManager.ts`, `PhysicsSystem.ts`):**
  - Chỉ xử lý dữ liệu và toán học 2D trên mặt phẳng đất XZ: tọa độ `(x, z)`, vận tốc, góc xoay `rotationY` (radian), máu (`hp` / `maxHp`), hitbox (`radius`), cooldown, i-frames và trạng thái sống/chết.
  - **TUYỆT ĐỐI KHÔNG** import `three`, `THREE.Mesh`, `THREE.Object3D`, hay tải bất kỳ file 3D / texture / audio nào trong các file Logic và Physics.
- **`GameEngine.ts` (`src/core/GameEngine.ts`):**
  - Đóng vai trò điều phối (orchestrator): sở hữu Three.js `Scene`, `Camera`, `WebGLRenderer`, vòng lặp game (`requestAnimationFrame` với `deltaTime`), trạng thái game (`PLAYING` / `GAME_OVER`), và đồng bộ vòng đời giữa danh sách Logic và danh sách Visual.
  - Không viết logic vật lý hay AI phức tạp trực tiếp bên trong mesh; luôn ủy quyền cho `*Logic.ts` và `PhysicsSystem.ts`.

## 2. Visual chỉ đọc dữ liệu từ Logic (Read-Only View Layer)

- **Các file `*Visual.ts` (`PlayerVisual.ts`, `EnemyVisual.ts`, `ProjectileVisual.ts`):**
  - Chỉ đọc trạng thái từ instance `*Logic` tương ứng để cập nhật `position`, `rotation`, hiệu ứng nhấp nháy (i-frames / hit flash), hoặc ẩn/hiện mesh.
  - **KHÔNG** thay đổi dữ liệu gameplay trong `*Logic` từ `*Visual`.
- **Cơ chế Greyboxing & Thay thế Asset:**
  - Mọi khối hình học tạm (placeholder) phải được gói gọn trong hàm `createPlaceholderMesh()`.
  - Khi tải model, Visual gọi `AssetLoader.loadModel(entityKey, () => createPlaceholderMesh())`. Nếu file `.glb` chưa tồn tại trong `public/assets/models/`, game tự động fallback sang khối placeholder mà không crash.

## 3. Quy chuẩn hệ tọa độ & Tỷ lệ (Coordinate System & Scale)

- **Đơn vị đo:** Hệ mét chuẩn (`1 unit = 1m`).
- **Mặt phẳng gameplay:** Mặt đất nằm tại `y = 0`. Toàn bộ di chuyển và va chạm diễn ra trên mặt phẳng `XZ`.
- **Tâm gốc (Pivot) bắt buộc:** Mọi thực thể đứng trên mặt đất (Player, Enemy, Props) **phải có tâm gốc (pivot) nằm ở đáy giữa (`y = 0`)**.
  - Với khối hình học placeholder: đẩy geometry hoặc mesh con lên `y = height / 2` bên trong `THREE.Group` gốc để `group.position.set(logic.x, 0, logic.z)` đặt vật thể khớp chính xác trên mặt sàn, không bị chìm hay lơ lửng.
  - Với model `.glb` thật: ưu tiên export pivot ở đáy giữa; nếu model bị lệch, tinh chỉnh qua `positionOffset`, `rotationOffset`, `scale` trong `src/config/assetsManifest.ts`.
- **Quy ước góc xoay `rotationY`:** `rotationY = 0` hướng về `+Z`, xoay theo chuẩn `Math.atan2(dirX, dirZ)` khớp trực tiếp với `object3D.rotation.y` trong Three.js.

## 4. Không hardcode thông số gameplay (Data-Driven Config)

- **Mọi con số gameplay** (tốc độ di chuyển, máu, sát thương, tầm bắn, tốc độ bắn, bán kính hitbox, thời gian i-frames, tốc độ spawn quái, góc/offset camera, kích thước đấu trường...) **bắt buộc phải khai báo trong `src/config/gameConfig.ts`**.
- **Mọi đường dẫn asset và thông số căn chỉnh model** (`path`, `scale`, `rotationOffset`, `positionOffset`) **bắt buộc phải khai báo trong `src/config/assetsManifest.ts`**.
- Không đặt magic number rải rác trong file Logic, Visual, hay Engine.

---

## 5. Quy trình lắp Asset `.glb` ở giai đoạn sau

1. Đặt file `.glb` vào `public/assets/models/` (ví dụ: `public/assets/models/player.glb`).
2. Kiểm tra hoặc cập nhật đường dẫn và thông số căn chỉnh (`scale`, `rotationOffset`, `positionOffset`) trong `src/config/assetsManifest.ts`.
3. Chạy lại game — `AssetLoader` sẽ tự động phát hiện file `.glb` hợp lệ và thay thế khối hình học placeholder mà **không cần sửa bất kỳ dòng code logic nào**.

---

## 6. Quy chuẩn Font chữ UI (Typography)

- Toàn bộ dự án dùng thống nhất 2 Google Fonts khai báo qua CSS variables trong `src/style.css`:
  - `--font-display` (**`Big Shoulders Stencil`**): Dành cho tên game (`LAST TANK STANDING`), tiêu đề lớn không dấu (`GARAGE`, `GAME OVER`), và các số liệu nhấn mạnh (đồng hồ, Kills, chỉ số nổi bật).
  - `--font-ui` (**`Be Vietnam Pro`**): Dành cho toàn bộ nội dung tiếng Việt có dấu, nút bấm, HUD, mô tả nâng cấp, Skill Tree và dòng nhắc `"NHẤN NÚT BẤT KỲ"`.
- Không tự ý khai báo font hệ thống rời rạc trong từng component; luôn tham chiếu `var(--font-display)` hoặc `var(--font-ui)`.

---

## 7. Quy chuẩn đặt tên & Khai báo 3D Asset Map (`public/assets/models/maps/`)

- Toàn bộ model 3D phục vụ địa hình và vật cản màn chơi đặt trong `public/assets/models/maps/` và **bắt buộc khai báo tập trung** trong `MAP_TERRAIN_MANIFEST` và `MAP_OBSTACLES_MANIFEST` tại `src/config/assetsManifest.ts`:
  - **Mặt đất (Terrain):** Tên file bắt đầu bằng `map-...` (ví dụ: `map-sa-mac.glb`, `map-rung.glb`, `map-mat-trang.glb`).
  - **Vật cản (Obstacles):** Phân loại tự động theo từ khóa trong tên file:
    - **Sa mạc (`sa-mac`):** chứa `samac` hoặc `sa-mac` (ví dụ: `da-samac-01.glb`, `da-samac-nho-01.glb`, `thap-samac.glb`).
    - **Rừng rậm (`rung-ram`):** chứa `rung`.
    - **Mặt trăng (`mat-trang`):** chứa `mat-trang` hoặc `mtrang`.
- **Tách biệt Logic / Visual cho Map:**
  - Sinh tọa độ, góc xoay Y, scale và bán kính hitbox vật cản hoàn toàn bằng toán học thuần trong `src/core/MapObstacleSystem.ts` & `src/core/PhysicsSystem.ts` dựa trên cấu hình ở `src/config/gameConfig.ts` (**không** import Three.js).
  - `AssetLoader.ts` tải bất đồng bộ model của map theo nhu cầu (đồng bộ với `DoorTransition.ts`) và chuẩn hóa pivot chạm sàn (`y = 0`), có fallback gọn nếu file lỗi/thiếu.
  - `LevelVisual.ts` chỉ đọc danh sách `MapObstacleLogic` để dựng mesh và dọn sạch khi thoát trận/đổi map.
