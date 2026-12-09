import type { CharacterExpression } from './assetsManifest';

export type { CharacterExpression };

export type DialogueSentiment = 'positive' | 'neutral' | 'serious' | 'negative';

export type DialogueAnimationId =
  | 'portrait-bounce-up'
  | 'portrait-lean-in'
  | 'portrait-slide-calm'
  | 'portrait-nod-confirm'
  | 'portrait-angry-jolt';

export interface DialogueLine {
  /** Defaults to `GAME_CONFIG.dialogue.defaultSpeaker` ('TIẾN SĨ HOÀNG · NHÀ NGHIÊN CỨU') */
  readonly speaker?: string;
  readonly text: string;
  /** Guides automatic expression cycling & portrait transition animation */
  readonly sentiment: DialogueSentiment;
  /** Optional explicit expression override */
  readonly expression?: CharacterExpression;
}

export type DialogueSequenceId =
  | 'story_intro'
  | 'tutorial_garage'
  | 'tutorial_map_select'
  | 'tutorial_combat'
  | 'story_ending';

export interface DialogueSequence {
  readonly id: DialogueSequenceId;
  readonly title: string;
  readonly lines: readonly DialogueLine[];
}

/**
 * Centralized Story & Progressive Onboarding Scripts (`TIẾN SĨ HOÀNG · NHÀ NGHIÊN CỨU`).
 * Edit sequences here to update game narrative & tutorials without touching UI code.
 */
export const DIALOGUE_SEQUENCES: Record<DialogueSequenceId, DialogueSequence> = {
  story_intro: {
    id: 'story_intro',
    title: 'Mở đầu cốt truyện — Asterion',
    lines: [
      {
        text: 'Chào mừng tới trạm điều khiển, Chỉ huy! Tôi là Tiến sĩ Hoàng. Trước mặt cậu là Asterion — tổ hợp thử nghiệm xe tăng trên Mặt Trăng với 3 vùng địa hình do AI trung tâm AURA quản lý.',
        sentiment: 'positive',
        expression: 'vui-1',
      },
      {
        text: 'Trong một lần khai thác sâu, một tín hiệu vô tuyến lạ đã xâm nhập làm nhiễu loạn toàn mạng lưới. AURA bật giao thức phòng thủ khẩn cấp nhưng mất khả năng phân biệt bạn–thù, biến cả 3 khu vực thành chiến trường.',
        sentiment: 'serious',
        expression: 'nghiem-tuc',
      },
      {
        text: 'Tệ hơn nữa, mọi xe thăm dò và cả 3 cỗ xe tăng chuyên dụng chúng tôi cử đi đều bị tín hiệu đó chiếm quyền! Giờ chúng đã trở thành những kẻ chỉ huy thù địch kiểm soát từng phân khu.',
        sentiment: 'negative',
        expression: 'tuc-gian',
      },
      {
        text: 'Cậu là phương án cuối cùng: LT-07 — mẫu xe tăng vận hành hoàn toàn độc lập khỏi AURA, mang cấu trúc module linh hoạt để trực tiếp đột phá và ngắt kết nối từng khu vực tại chỗ.',
        sentiment: 'serious',
        expression: 'nghiem-tuc',
      },
      {
        text: 'Đừng lo, chúng ta sẽ chuẩn bị thật kỹ trước khi xuất kích. Vào Garage ngay đi — tôi sẽ hướng dẫn cậu thiết lập cỗ máy LT-07 của riêng mình!',
        sentiment: 'positive',
        expression: 'vui-2',
      },
    ],
  },

  tutorial_garage: {
    id: 'tutorial_garage',
    title: 'Hướng dẫn Garage tùy biến',
    lines: [
      {
        text: 'Đây là Garage tùy biến của LT-07. Cậu có thể đặt Tên xe và Số hiệu định danh ở bảng trên — thông tin này sẽ đi theo hồ sơ chiến đấu của cậu suốt chiến dịch.',
        sentiment: 'positive',
        expression: 'vui-1',
      },
      {
        text: 'Bên dưới là 6 lớp sơn phủ chiến thuật. Không chỉ để làm đẹp đâu — mỗi màu sơn đi kèm một Nội tại riêng biệt như tăng máu tối đa, hồi máu khi lên cấp, tăng tốc bắn hay kháng bùn lầy.',
        sentiment: 'positive',
        expression: 'vui-2',
      },
      {
        text: 'Hãy thử đổi màu và đọc kỹ dòng nội tại ngay bên dưới. Khi đã ưng ý, chuyển sang màn Chọn Bản Đồ để tôi phân tích địa hình cho cậu!',
        sentiment: 'serious',
        expression: 'nghiem-tuc',
      },
    ],
  },

  tutorial_map_select: {
    id: 'tutorial_map_select',
    title: 'Hướng dẫn Chọn Bản Đồ & Địa hình',
    lines: [
      {
        text: 'Chú ý thanh trạng thái màu! Tùy theo sự kết hợp giữa màu sơn cậu chọn và địa hình từng phân khu, LT-07 sẽ nhận 1 trong 3 trạng thái: Ngụy Trang, Trung Tính hoặc Tương Phản.',
        sentiment: 'serious',
        expression: 'nghiem-tuc',
      },
      {
        text: 'Ngụy Trang (màu tệp địa hình) giúp kéo dài thời gian cảnh báo đòn địch để dễ né; Trung Tính giữ chỉ số ổn định; còn Tương Phản (màu nổi bật) chấp nhận rủi ro cao hơn để đổi lấy lợi thế giao tranh.',
        sentiment: 'positive',
        expression: 'vui-2',
      },
      {
        text: 'Cả 3 khu vực của Asterion đều cực kỳ khắc nghiệt: Mặt Trăng có mưa thiên thạch nổ gây sát thương cả địch lẫn ta; Rừng Rậm đầy vũng bùn kéo tụt tốc độ; còn Sa Mạc có bão cát làm giảm mạnh tầm bắn và tốc độ xả đạn!',
        sentiment: 'negative',
        expression: 'tuc-gian',
      },
      {
        text: 'Gợi ý từ tôi: Vào Rừng Rậm hãy ưu tiên màu xanh rừng kháng bùn; lên Mặt Trăng nên chọn màu Ngụy Trang để dễ né thiên thạch hoặc màu Bạc bền bỉ hồi máu; còn ở Sa Mạc hãy chọn màu tăng tốc bắn để bù lại bão cát.',
        sentiment: 'positive',
        expression: 'vui-1',
      },
      {
        text: 'Cậu có thể quay lại Garage đổi màu bất cứ lúc nào. Đọc kỹ đặc trưng từng khu vực rồi chọn điểm đổ bộ để bắt đầu thôi!',
        sentiment: 'positive',
        expression: 'vui-2',
      },
    ],
  },

  tutorial_combat: {
    id: 'tutorial_combat',
    title: 'Hướng dẫn Chiến đấu & Nâng cấp',
    lines: [
      {
        text: 'LT-07 đã tiếp đất! Dùng các phím W, A, S, D (hoặc phím mũi tên) để điều khiển xe cơ động né đạn — tháp pháo sẽ tự động khóa và khai hỏa vào mục tiêu trong tầm bắn.',
        sentiment: 'positive',
        expression: 'vui-1',
      },
      {
        text: 'Hãy tận dụng các phím kỹ năng/đột kích đúng thời điểm để thoát vây, và bấm ESC bất cứ lúc nào để tạm dừng trận đấu hoặc mở Cài Đặt.',
        sentiment: 'serious',
        expression: 'nghiem-tuc',
      },
      {
        text: 'Hạ địch để thu thập hạt EXP xanh lá (và EXP tím từ quái tinh nhuệ). Mỗi khi đầy thanh EXP, trận đấu dừng lại để cậu chọn 1 trong 3 Lõi Nâng Cấp — bấm 1, 2, 3 hoặc click trực tiếp.',
        sentiment: 'positive',
        expression: 'vui-2',
      },
      {
        text: 'Lưu ý quan trọng: Lõi chỉ số tăng lực ngay (nhưng giáp ảo cộng thêm sẽ không tự hồi nếu chưa lắp Module Thiết Giáp 2), còn các Module thuộc 3 nhánh Hỏa Lực – Thiết Giáp – Xung Kích sẽ nâng cấp trực tiếp hình dáng xe. Chọn nâng cấp khởi đầu và sống sót nhé!',
        sentiment: 'negative',
        expression: 'tuc-gian',
      },
    ],
  },

  story_ending: {
    id: 'story_ending',
    title: 'Đoạn kết cốt truyện — Tín hiệu ẩn sâu',
    lines: [
      {
        text: 'Chỉ huy, dữ liệu cuối cùng LT-07 thu được rất bất thường: tín hiệu nhiễu loạn ban đầu không hề xuất phát từ AURA — hệ thống trung tâm chỉ là nơi tiếp nhận và khuếch đại nó.',
        sentiment: 'serious',
        expression: 'nghiem-tuc',
      },
      {
        text: 'Dù mạng lưới phòng thủ đã suy yếu, nguồn phát thực sự vẫn chưa được xác định. Asterion đã im lặng. Nhưng tín hiệu vẫn còn đó, sâu bên dưới bề mặt Mặt Trăng...',
        sentiment: 'negative',
        expression: 'tuc-gian',
      },
    ],
  },
};

/**
 * Combined review sequence triggered by Main Menu `HƯỚNG DẪN [F1]`:
 * replays `story_intro` followed by the core combat/upgrade walkthrough (`tutorial_combat`)
 * without touching first-time onboarding flags.
 */
export function getMainMenuGuideLines(): readonly DialogueLine[] {
  return [
    ...DIALOGUE_SEQUENCES.story_intro.lines,
    ...DIALOGUE_SEQUENCES.tutorial_combat.lines,
  ];
}
