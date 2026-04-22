"""
장기 게임 GUI (Pygame) - Premium Design
"""
import pygame
import math
import os
import subprocess
from typing import Optional, Tuple, List
from janggi_board import JanggiBoard, Player, Piece, PieceType

# 색상 정의 (Premium)
WOOD_BG = (93, 64, 55)         # 진한 월넛 색상 (보드 배경)
WOOD_LIGHT = (215, 204, 200)   # 밝은 베이지 (격자선 근처 하이라이트용)
LINE_COLOR = (255, 235, 59)    # 밝은 금색 (격자선)
PIECE_CHO_BG = (76, 175, 80)   # 초나라 기물 배경 (녹색 옥 - Jade)
PIECE_HAN_BG = (183, 28, 28)   # 한나라 기물 배경 (붉은 칠) - 실제로는 둘 다 나무색이지만 구분감을 위해
# 실제 장기알: 초나라(초록 글씨), 한나라(빨강 글씨), 알 자체는 밝은 나무색
# Premium Design: 밝은 단풍나무(Maple) 색상 알에 음각으로 글씨를 새김
PIECE_WOOD_BASE = (255, 248, 225)  # 아주 밝은 크림/나무색
PIECE_WOOD_SHADOW = (215, 204, 200)
CHO_TEXT_COLOR = (27, 94, 32)      # 짙은 초록 (Calligraphy Ink)
HAN_TEXT_COLOR = (183, 28, 28)     # 짙은 빨강 (Stamp Ink)

class Animation:
    """애니메이션 클래스"""
    def __init__(self, start_pos: Tuple[int, int], end_pos: Tuple[int, int], duration: float = 0.3):
        self.start_pos = start_pos
        self.end_pos = end_pos
        self.duration = duration
        self.elapsed = 0.0
        self.active = True
    
    def update(self, dt: float) -> bool:
        """애니메이션 업데이트"""
        if not self.active:
            return False
        
        self.elapsed += dt
        if self.elapsed >= self.duration:
            self.active = False
            return False
        return True
    
    def get_position(self) -> Tuple[int, int]:
        """현재 위치 반환 (보간)"""
        if not self.active:
            return self.end_pos
        
        t = self.elapsed / self.duration
        # Ease-out cubic: t * t * t 보다 부드럽게 끝남
        t = 1 - pow(1 - t, 3)
        
        x = int(self.start_pos[0] + (self.end_pos[0] - self.start_pos[0]) * t)
        y = int(self.start_pos[1] + (self.end_pos[1] - self.start_pos[1]) * t)
        return (x, y)

class JanggiGUI:
    """장기 게임 GUI"""
    
    def __init__(self, board: JanggiBoard):
        pygame.init()
        self.board = board
        self.width = 900
        self.height = 1000
        self.screen = pygame.display.set_mode((self.width, self.height))
        pygame.display.set_caption("장기 (Janggi) - Premium")
        
        self.cell_width = 80
        self.cell_height = 80
        self.board_start_x = 100
        self.board_start_y = 100 
        
        self.selected_piece = None
        self.valid_moves = []
        self.hovered_piece = None
        self.hovered_valid_moves = []
        self.animation = None
        self.animating_piece = None
        self.animating_from = None
        self.animating_to = None
        self.last_move_time = 0.0  # 초기화: 첫 수 이전의 AttributeError 방지
        
        # 이미지 로드 (장기알 배경)
        self.piece_bg = None
        try:
            image_path = os.path.join(os.path.dirname(__file__), "janggi_piece_bg.png")
            if os.path.exists(image_path):
                original_image = pygame.image.load(image_path).convert_alpha()
                # 이미지 크기별로 캐싱 (왕, 일반, 졸/사)
                self.piece_bg_king = pygame.transform.smoothscale(original_image, (84, 84))
                self.piece_bg_major = pygame.transform.smoothscale(original_image, (72, 72))
                self.piece_bg_minor = pygame.transform.smoothscale(original_image, (60, 60))
                self.piece_bg = True # Load success flag
        except Exception as e:
            print(f"Failed to load piece image: {e}")
            self.piece_bg = None

        # 폰트 로드 (맥OS 호환성 강화, Bold 적용)
        # 우선순위: 시스템에 설치된 명조체 > 고딕체 > 기본
        self.font_large = self._load_font(['applemyungjo', 'applesdgothicneo', 'gungsuh', 'nanummyeongjo', 'batang'], 52, bold=False)
        self.font_medium = self._load_font(['applemyungjo', 'applesdgothicneo', 'gungsuh', 'nanummyeongjo', 'batang'], 40, bold=False)
        self.font_small = self._load_font(['applemyungjo', 'applesdgothicneo', 'gungsuh', 'nanummyeongjo', 'batang'], 28, bold=False)
        self.font_tiny = self._load_font(['applemyungjo', 'applesdgothicneo', 'gungsuh', 'nanummyeongjo', 'batang'], 20, bold=False)
        self.font_micro = self._load_font(['applemyungjo', 'applesdgothicneo', 'gungsuh', 'nanummyeongjo', 'batang'], 16, bold=False)
        self.font_nano = self._load_font(['applemyungjo', 'applesdgothicneo', 'gungsuh', 'nanummyeongjo', 'batang'], 14, bold=False)
        
        self.win_rate_str = "0승 0무 0패"
        # 무승부 제안 버튼 위치 및 크기 최적화 (가운데 상단)
        # 너비 100, 높이 24로 콤팩트하게 설정
        # 무승부 제안 버튼 위치 및 크기 최적화 (가운데 상단)
        # 너비 100, 높이 24로 콤팩트하게 설정
        self.draw_button_rect = pygame.Rect(self.width // 2 - 160, 23, 100, 24)
        self.save_button_rect = pygame.Rect(self.width // 2 - 50, 23, 100, 24)
        self.load_button_rect = pygame.Rect(self.width // 2 + 60, 23, 100, 24)
        
        # 복기용 플레이 버튼 (장기판 아래)
        # 900행 근처에 배치
        btn_y = 920
        btn_w, btn_h = 60, 40
        spacing = 20
        start_x = self.width // 2 - (btn_w * 5 + spacing * 4) // 2
        
        self.play_start_rect = pygame.Rect(start_x, btn_y, btn_w, btn_h)
        self.play_prev_rect = pygame.Rect(start_x + (btn_w + spacing), btn_y, btn_w, btn_h)
        self.play_next_rect = pygame.Rect(start_x + (btn_w + spacing) * 2, btn_y, btn_w, btn_h)
        self.play_end_rect = pygame.Rect(start_x + (btn_w + spacing) * 3, btn_y, btn_w, btn_h)
        self.play_exit_rect = pygame.Rect(start_x + (btn_w + spacing) * 4, btn_y, btn_w, btn_h)

        self.restart_button_rect = pygame.Rect(self.width // 2 - 130, self.height // 2 + 100, 120, 40)
        self.quit_button_rect = pygame.Rect(self.width // 2 + 10, self.height // 2 + 100, 120, 40)
        self.draw_proposal_msg = None
        self.draw_proposal_time = 0
        
        # 복기 모드 관련
        self.review_mode = False
        self.review_index = 0  # 0: 초기 상태, 1: 첫 수 이후, ...
        self.review_game_data = None
        self.review_board = None


    def _load_font(self, font_names: List[str], size: int, bold: bool = False) -> pygame.font.Font:
        """폰트 로드 유틸리티 (웹 환경 및 한자 지원 최적화)"""
        # 1. 로컬 TTF 파일 시도 (절대 경로 및 상대 경로 모두 확인)
        base_path = os.path.dirname(__file__)
        font_files = [
            os.path.join(base_path, "JanggiFont.ttf"),
            "JanggiFont.ttf",
            os.path.join(base_path, "NanumGothic.ttf"),
            "NanumGothic.ttf",
            os.path.join(base_path, "NanumMyeongjo.ttf"),
            "NanumMyeongjo.ttf"
        ]
        
        for f in font_files:
            try:
                if os.path.exists(f):
                    font = pygame.font.Font(f, size)
                    # 한자 하나를 테스트로 렌더링해서 제대로 로드되는지 확인
                    test_surf = font.render("漢", True, (0,0,0))
                    if test_surf.get_width() > 5:
                        return font
            except Exception as e:
                print(f"Failed to load font {f}: {e}")

        # 2. 시스템 폰트 시도 (한자 지원이 좋은 순서대로)
        # 웹(pygbag) 환경에서는 'sans-serif' 등이 브라우저 기본 폰트로 매핑될 수 있음
        system_font_priorities = [
            'applemyungjo', 'applesdgothicneo', 'notosanscjk', 
            'hiraginosansgb', 'stsong', 'nanummyeongjo', 
            'gungsuh', 'batang', 'malgungothic', 'arial'
        ]
        
        available_fonts = pygame.font.get_fonts()
        for name in system_font_priorities:
            if name.lower() in available_fonts:
                try:
                    font = pygame.font.SysFont(name, size, bold=bold)
                    test_surf = font.render("漢", True, (0,0,0))
                    if test_surf.get_width() > 5:
                        return font
                except:
                    continue

        # 3. 요청된 font_names 시도
        for name in font_names:
            if name.lower() in available_fonts:
                try:
                    return pygame.font.SysFont(name, size, bold=bold)
                except:
                    continue
        
        # 마지막 수단
        return pygame.font.Font(None, size)
    
    def board_to_screen(self, board_x: int, board_y: int) -> Tuple[int, int]:
        """보드 좌표를 화면 좌표로 변환"""
        screen_x = self.board_start_x + board_y * self.cell_width
        screen_y = self.board_start_y + board_x * self.cell_height
        return (screen_x, screen_y)
    
    def screen_to_board(self, screen_x: int, screen_y: int) -> Optional[Tuple[int, int]]:
        """화면 좌표를 보드 좌표로 변환"""
        board_y = round((screen_x - self.board_start_x) / self.cell_width)
        board_x = round((screen_y - self.board_start_y) / self.cell_height)
        
        if 0 <= board_x < 10 and 0 <= board_y < 9:
            # 클릭 범위 확인 (더 넓게)
            cell_x = self.board_start_x + board_y * self.cell_width
            cell_y = self.board_start_y + board_x * self.cell_height
            dist = math.sqrt((screen_x - cell_x)**2 + (screen_y - cell_y)**2)
            if dist <= self.cell_width * 0.6: # 반지름보다 살짝 크게 허용
                return (board_x, board_y)
        return None
    
    def draw_board(self):
        """보드 그리기 (Premium Wood Texture)"""
        # 전체 배경
        self.screen.fill((40, 30, 25)) # 아주 어두운 고동색 배경
        
        # 보드판 영역
        board_rect = pygame.Rect(
            self.board_start_x - 30,
            self.board_start_y - 30,
            self.cell_width * 8 + 60,
            self.cell_height * 9 + 60
        )
        
        # 보드 그림자
        shadow_rect = board_rect.copy()
        shadow_rect.move_ip(10, 10)
        pygame.draw.rect(self.screen, (20, 15, 10), shadow_rect, border_radius=10)
        
        # 보드 본체
        pygame.draw.rect(self.screen, WOOD_BG, board_rect, border_radius=5)
        # 보드 테두리 장식
        pygame.draw.rect(self.screen, (140, 100, 80), board_rect, 5, border_radius=5)
        
        # 격자선 그리기
        grid_color = (200, 180, 140) # 부드러운 나무색 라인
        
        # 가로선
        for i in range(10):
            start = self.board_to_screen(i, 0)
            end = self.board_to_screen(i, 8)
            pygame.draw.line(self.screen, grid_color, start, end, 2)
            
        # 세로선
        for j in range(9):
            start = self.board_to_screen(0, j)
            end = self.board_to_screen(9, j)
            # 강(River) 부분은 끊어야 함? 장기에는 강이 없지만(중국 샹치와 다름),
            # 한국 장기는 모든 격자가 이어져 있음. 다만 통상적으로 줄을 얇게 그림.
            pygame.draw.line(self.screen, grid_color, start, end, 2)

        # 궁성 (X자)
        # 초나라 (0~2행)
        p1 = self.board_to_screen(0, 3)
        p2 = self.board_to_screen(2, 5)
        p3 = self.board_to_screen(0, 5)
        p4 = self.board_to_screen(2, 3)
        pygame.draw.line(self.screen, grid_color, p1, p2, 2)
        pygame.draw.line(self.screen, grid_color, p3, p4, 2)
        
        # 한나라 (7~9행)
        p1 = self.board_to_screen(7, 3)
        p2 = self.board_to_screen(9, 5)
        p3 = self.board_to_screen(7, 5)
        p4 = self.board_to_screen(9, 3)
        pygame.draw.line(self.screen, grid_color, p1, p2, 2)
        pygame.draw.line(self.screen, grid_color, p3, p4, 2)
        
        # 화점(Flower points) - 장기판 장식용 점
        dots = [(0,0), (0,8), (9,0), (9,8), (2,1), (2,7), (7,1), (7,7), (3,0), (3,2), (3,4), (3,6), (3,8), (6,0), (6,2), (6,4), (6,8)]
        # 위의 점들은 바둑판 기준이고 장기는 보통 
        # (2,0), (2,8) 이 아니고 (2,1), (2,7) 부분(포 위치)나 (3,2,4,6) 졸 위치에 장식이 있을 수 있음
        # 심플하게 모서리 장식만
        
    def _get_octagon_points(self, center_x: int, center_y: int, size: float) -> List[Tuple[int, int]]:
        """팔각형 좌표 생성 (크기별)"""
        points = []
        # 장기알은 정팔각형이 아니라 약간 둥근 팔각형 느낌이 많지만, 여기선 기하학적 팔각형으로 깔끔하게
        # 0도부터 시작해서 45도씩
        for i in range(8):
            angle_deg = 22.5 + i * 45
            angle_rad = math.radians(angle_deg)
            px = center_x + size * math.cos(angle_rad)
            py = center_y + size * math.sin(angle_rad)
            points.append((px, py))
        return points

    def draw_piece(self, piece: Piece, pos: Optional[Tuple[int, int]] = None, alpha: int = 255):
        """말 그리기 (Image Asset + Text Overlay)"""
        if pos is None:
            cx, cy = self.board_to_screen(piece.x, piece.y)
        else:
            cx, cy = pos
            
        # 크기 설정
        if piece.type == PieceType.KING:
            size_px = 84
            inner_size = 42
            font = self.font_large
            img = self.piece_bg_king
        elif piece.type in [PieceType.CHARIOT, PieceType.CANNON, PieceType.HORSE, PieceType.ELEPHANT]:
            size_px = 72
            inner_size = 36
            font = self.font_medium
            img = self.piece_bg_major
        else: # SOLDIER, GUARD
            size_px = 60
            inner_size = 30
            font = self.font_small
            img = self.piece_bg_minor

        # 투명도 적용을 위한 레이어
        if alpha < 255:
            # 투명도 적용을 위해 임시 Surface 생성
            piece_surface = pygame.Surface((size_px + 20, size_px + 20), pygame.SRCALPHA)
            local_cx, local_cy = (size_px//2 + 10), (size_px//2 + 10) # 임시 Surface 내에서의 중심
        else:
            piece_surface = self.screen
            local_cx, local_cy = cx, cy

        # 1. 배경 이미지 그리기 (없으면 팔각형 그리기)
        if self.piece_bg and img:
            # 이미지 중앙 정렬
            img_rect = img.get_rect(center=(local_cx, local_cy))
            
            # 그림자 (크기 및 투명도 축소)
            # 투명도 적용시에는 그림자 생략하거나 간단히
            if alpha == 255:
                shadow_surface = pygame.Surface((size_px, size_px), pygame.SRCALPHA)
                pygame.draw.circle(shadow_surface, (0, 0, 0, 60), (size_px//2, size_px//2), size_px//2 - 2)
                self.screen.blit(shadow_surface, (cx - size_px//2 + 1, cy - size_px//2 + 1))
            
            piece_surface.blit(img, img_rect)
        else:
            # Fallback (Manual Drawing)
            points = self._get_octagon_points(local_cx, local_cy, inner_size)
            if alpha == 255:
                pygame.draw.polygon(self.screen, (0,0,0,40), [(x+1, y+1) for x,y in points])
            pygame.draw.polygon(piece_surface, PIECE_WOOD_BASE, points)
            pygame.draw.polygon(piece_surface, (180, 160, 140), points, 2)

        # 2. 텍스트 그리기 (Normal weight)
        char = piece.type.get_display_char(piece.player)
        color = CHO_TEXT_COLOR if piece.player == Player.CHO else HAN_TEXT_COLOR
        
        # 음각 효과: 밝은 그림자를 아래에 깔고 진한 글씨를 위에
        # 텍스트 자체에는 alpha를 적용하지 않음 (전체 surface의 set_alpha로 처리)
        shadow_col = (255, 255, 255, 100)
        main_col = color
        
        text_shadow = font.render(char, True, shadow_col)
        text_main = font.render(char, True, main_col)
        
        shadow_rect = text_shadow.get_rect(center=(local_cx + 1, local_cy + 1))
        main_rect = text_main.get_rect(center=(local_cx, local_cy))
        
        piece_surface.blit(text_shadow, shadow_rect)
        piece_surface.blit(text_main, main_rect)
        
        if alpha < 255:
            piece_surface.set_alpha(alpha) # 전체 투명도 적용
            self.screen.blit(piece_surface, (cx - local_cx, cy - local_cy))
        
        # 선택 효과
        if self.selected_piece == piece:
            glow_radius = inner_size + 4
            pygame.draw.circle(self.screen, (255, 255, 0), (cx, cy), glow_radius, 3)

    def draw_valid_moves(self, moves: List[Tuple[int, int]], is_selected: bool = True):
        """이동 가능 위치 표시"""
        for move in moves:
            cx, cy = self.board_to_screen(move[0], move[1])
            
            # 맥동 효과
            pulse = (math.sin(pygame.time.get_ticks() * 0.005) + 1) * 0.5 # 0 ~ 1
            radius = 10 + pulse * 4
            
            target = self.board.board[move[0]][move[1]]
            if target:
                # 공격 가능 (빨강)
                surface = pygame.Surface((40, 40), pygame.SRCALPHA)
                pygame.draw.circle(surface, (255, 50, 50, 150), (20, 20), radius)
                pygame.draw.circle(surface, (255, 255, 255, 200), (20, 20), radius, 2)
                self.screen.blit(surface, (cx - 20, cy - 20))
            else:
                # 이동 가능 (초록)
                surface = pygame.Surface((40, 40), pygame.SRCALPHA)
                pygame.draw.circle(surface, (50, 200, 50, 100), (20, 20), radius * 0.8)
                self.screen.blit(surface, (cx - 20, cy - 20))

    def draw_ui(self):
        """UI 그리기 (Hanja Turn Indicator)"""
        # 상단 정보창
        info_rect = pygame.Rect(0, 0, self.width, 70)
        pygame.draw.rect(self.screen, (30, 25, 20), info_rect)
        pygame.draw.line(self.screen, (100, 80, 60), (0, 70), (self.width, 70), 3)
        
        # 현재 차례 (한자 漢 / 楚)
        is_cho = self.board.current_player == Player.CHO
        
        # 한자 텍스트
        main_char = "楚" if is_cho else "漢"
        color = (100, 255, 100) if is_cho else (255, 100, 100)
        
        # 장식 효과 (배경 원)
        pygame.draw.circle(self.screen, (50, 40, 30), (50, 35), 25)
        pygame.draw.circle(self.screen, color, (50, 35), 25, 2)
        
        hanja_text = self.font_medium.render(main_char, True, color)
        hanja_rect = hanja_text.get_rect(center=(50, 35))
        self.screen.blit(hanja_text, hanja_rect)
        
        label_text = self.font_small.render("Turn", True, (200, 180, 160))
        self.screen.blit(label_text, (85, 22))
        
        # 전적 표시 - 더 작고 깔끔하게
        stats_text = self.font_tiny.render(self.win_rate_str, True, (200, 180, 160))
        stats_rect = stats_text.get_rect(topright=(self.width - 15, 15))
        self.screen.blit(stats_text, stats_rect)

        # SAVE / LOAD 버튼 (글씨 포함)
        mouse_pos = pygame.mouse.get_pos()
        for btn, label, rect in [(self.save_button_rect, "SAVE", self.save_button_rect), 
                                (self.load_button_rect, "LOAD", self.load_button_rect),
                                (self.draw_button_rect, "DRAW", self.draw_button_rect)]:
            color = (80, 70, 65) if rect.collidepoint(mouse_pos) else (60, 50, 45)
            pygame.draw.rect(self.screen, color, rect, border_radius=4)
            pygame.draw.rect(self.screen, (180, 160, 140), rect, 1, border_radius=4)
            
            btn_text = self.font_nano.render(label, True, (200, 180, 160))
            btn_rect = btn_text.get_rect(center=rect.center)
            self.screen.blit(btn_text, btn_rect)

        # 복기 모드 재생 버튼 (항상 또는 복기 모드일 때만? 일단 항상 또는 로드된 후)
        if self.review_mode:
            for rect, label in [(self.play_start_rect, "<<"), (self.play_prev_rect, "<"), 
                                (self.play_next_rect, ">"), (self.play_end_rect, ">>"),
                                (self.play_exit_rect, "EXIT")]:
                color = (80, 70, 65) if rect.collidepoint(mouse_pos) else (60, 50, 45)
                pygame.draw.rect(self.screen, color, rect, border_radius=4)
                pygame.draw.rect(self.screen, (180, 160, 140), rect, 1, border_radius=4)
                
                # EXIT 글씨 크기 조정
                font = self.font_nano if label == "EXIT" else self.font_small
                txt = font.render(label, True, (200, 180, 160))
                txt_rect = txt.get_rect(center=rect.center)
                self.screen.blit(txt, txt_rect)
            
            # 현재 몇 수째인지 표시
            step_text = self.font_tiny.render(f"Move: {self.review_index} / {len(self.review_game_data['move_history'])}", True, (200, 180, 160))
            self.screen.blit(step_text, (self.width // 2 - step_text.get_width() // 2, 970))

        # 무승부 제안 메시지 표시
        if self.draw_proposal_msg and pygame.time.get_ticks() - self.draw_proposal_time < 3000:
            msg_surface = self.font_medium.render(self.draw_proposal_msg, True, (255, 255, 255))
            msg_rect = msg_surface.get_rect(center=(self.width // 2, 100))
            # 반투명 배경
            bg_rect = msg_rect.inflate(20, 10)
            bg_surface = pygame.Surface((bg_rect.width, bg_rect.height), pygame.SRCALPHA)
            bg_surface.fill((0, 0, 0, 150))
            self.screen.blit(bg_surface, bg_rect.topleft)
            self.screen.blit(msg_surface, msg_rect)

        
        # 게임 종료 오버레이
        if self.board.game_over:
            overlay = pygame.Surface((self.width, self.height), pygame.SRCALPHA)
            overlay.fill((0, 0, 0, 180))
            self.screen.blit(overlay, (0, 0))
            
            if self.board.is_draw:
                msg = self.font_large.render("DRAW", True, (200, 200, 200))
                r = msg.get_rect(center=(self.width//2, self.height//2))
                self.screen.blit(msg, r)
            else:
                winner_name = "楚 (CHO)" if self.board.winner == Player.CHO else "漢 (HAN)"
                win_color = (100, 255, 100) if self.board.winner == Player.CHO else (255, 100, 100)
                
                msg1 = self.font_large.render("GAME OVER", True, (255, 255, 255))
                msg2 = self.font_large.render(f"{winner_name} Wins!", True, win_color)
                
                r1 = msg1.get_rect(center=(self.width//2, self.height//2 - 40))
                r2 = msg2.get_rect(center=(self.width//2, self.height//2 + 40))
                
                self.screen.blit(msg1, r1)
                self.screen.blit(msg2, r2)
            
            # Restart / Quit 버튼
            mouse_pos = pygame.mouse.get_pos()
            
            # 다시시작 버튼
            btn_color = (80, 70, 65) if self.restart_button_rect.collidepoint(mouse_pos) else (60, 50, 45)
            pygame.draw.rect(self.screen, btn_color, self.restart_button_rect, border_radius=5)
            pygame.draw.rect(self.screen, (200, 180, 160), self.restart_button_rect, 1, border_radius=5)
            text = self.font_small.render("다시시작", True, (200, 180, 160))
            rect = text.get_rect(center=self.restart_button_rect.center)
            self.screen.blit(text, rect)
            
            # 그만두기 버튼
            btn_color = (80, 20, 20) if self.quit_button_rect.collidepoint(mouse_pos) else (60, 0, 0)
            pygame.draw.rect(self.screen, btn_color, self.quit_button_rect, border_radius=5)
            pygame.draw.rect(self.screen, (200, 180, 160), self.quit_button_rect, 1, border_radius=5)
            text = self.font_small.render("그만두기", True, (200, 180, 160))
            rect = text.get_rect(center=self.quit_button_rect.center)
            self.screen.blit(text, rect)


    def handle_mouse_motion(self, pos: Tuple[int, int]):
        """마우스 오버 처리"""
        if self.board.game_over or (self.animation and self.animation.active):
            self.hovered_piece = None
            return

        res = self.screen_to_board(pos[0], pos[1])
        if res:
            bx, by = res
            piece = self.board.board[bx][by]
            if piece and piece.player == self.board.current_player:
                self.hovered_piece = piece
                self.hovered_valid_moves = self.board.get_valid_moves(piece)
            else:
                self.hovered_piece = None
                self.hovered_valid_moves = []
        else:
            self.hovered_piece = None
            self.hovered_valid_moves = []

    def handle_click(self, pos: Tuple[int, int]) -> bool:
        """클릭 처리"""
        if self.board.game_over:
            if self.restart_button_rect.collidepoint(pos):
                return "RESTART"
            if self.quit_button_rect.collidepoint(pos):
                return "QUIT"
            return False
            
        # Review mode buttons handling
        if self.review_mode:
            if self.play_start_rect.collidepoint(pos):
                return "REVIEW_START"
            elif self.play_prev_rect.collidepoint(pos):
                return "REVIEW_PREV"
            elif self.play_next_rect.collidepoint(pos):
                return "REVIEW_NEXT"
            elif self.play_end_rect.collidepoint(pos):
                return "REVIEW_END"
            elif self.play_exit_rect.collidepoint(pos):
                return "REVIEW_EXIT" # This will be handled by JanggiGame to exit review mode

        if self.animation and self.animation.active:
            return False

        # Undo 버튼 확인은 main.py에서 할 수도 있고 여기서 헬퍼만 제공
        res = self.screen_to_board(pos[0], pos[1])
        if not res:
            self.selected_piece = None
            self.valid_moves = []
            return False
            
        bx, by = res
        clicked_piece = self.board.board[bx][by]
        
        # 1. 이미 선택된 말이 있고, 유효한 이동 위치를 클릭했으면 이동
        if self.selected_piece and (bx, by) in self.valid_moves:
            self.start_animation(self.selected_piece, (self.selected_piece.x, self.selected_piece.y), (bx, by))
            return True
            
        # 2. 내 말을 클릭했으면 선택
        if clicked_piece and clicked_piece.player == self.board.current_player:
            self.selected_piece = clicked_piece
            self.valid_moves = self.board.get_valid_moves(clicked_piece)
            return True
            
        # 3. 그 외 (빈땅 클릭 등) -> 선택 해제
        self.selected_piece = None
        self.valid_moves = []
        return False

    def start_animation(self, piece: Piece, start: Tuple[int, int], end: Tuple[int, int]):
        """이동 애니메이션 시작"""
        start_px = self.board_to_screen(start[0], start[1])
        end_px = self.board_to_screen(end[0], end[1])
        
        self.animation = Animation(start_px, end_px, 0.25) # 빠르고 부드럽게
        self.animating_piece = piece
        self.animating_from = start
        self.animating_to = end

    def update_animation(self, dt: float) -> bool:
        """애니메이션 틱 업데이트"""
        if self.animation and self.animation.active:
            self.animation.update(dt)
            return True
        elif self.animation and not self.animation.active:
            # 애니메이션 종료 시점에 실제 논리적 이동 수행
            # (main.py에서 handle_ai_turn 등과 연동되기 위해 여기서 True 반환하고
            # 실제 이동은 호출자가 처리하거나, 아니면 여기서 처리)
            # 구조상 여기서 처리하는게 깔끔함
            if self.animating_piece:
                self.board.make_move(self.animating_from, self.animating_to)
                
                # 장군 소리 재생 (턴이 이미 넘어갔으므로 현재 플레이어가 장군 상태인지 확인)
                if not self.board.game_over:
                    if self.board.is_in_check(self.board.current_player):
                        self._play_check_sound()
                    elif self.board.is_piece_under_attack(Player.HAN, PieceType.CHARIOT):
                        # 한나라 차가 위험하면 "차"라고 알림
                        self._play_cha_sound()
                    
                self.last_move_time = pygame.time.get_ticks() / 1000.0 # 시각 기록
                self.animating_piece = None
                self.selected_piece = None
                self.valid_moves = []
                self.animation = None
                return True
        return False
    
    def _is_macos(self):
        """macOS 환경인지 확인"""
        import platform
        return platform.system() == "Darwin"

    def _play_check_sound(self):
        """장군 소리 재생 (macOS 'say' 명령 사용)"""
        if not self._is_macos():
            return
        try:
            # subprocess.Popen을 사용하여 비동기적으로 실행 (UI 멈춤 방지)
            subprocess.Popen(['say', '장군'])
        except Exception as e:
            print(f"Failed to play sound: {e}")
            
    def _play_cha_sound(self):
        """한나라 차 위기 소리 재생 ("차")"""
        if not self._is_macos():
            return
        try:
            # 한나라 차가 죽을 위기일 때 "차"라고 음성 출력
            subprocess.Popen(['say', '차'])
        except Exception as e:
            print(f"Failed to play sound: {e}")
    
    def draw(self):
        """화면 그리기"""
        # 복기 모드인 경우 복기용 보드를 사용
        draw_board_obj = self.review_board if self.review_mode else self.board
        
        self.draw_board()
        
        # 유효 이동 표시 (복기 모드일 때는 표시하지 않음)
        if not self.review_mode:
            if self.selected_piece:
                self.draw_valid_moves(self.valid_moves, is_selected=True)
            elif self.hovered_piece:
                self.draw_valid_moves(self.hovered_valid_moves, is_selected=False)
            
        # 마지막 수 표시 (5초간 깜빡임, 복기 모드일 때는 정적으로 표시)
        current_time = pygame.time.get_ticks() / 1000.0
        elapsed_since_move = current_time - self.last_move_time
        
        flashing_target = None
        alpha = 255
        
        if self.review_mode:
            if draw_board_obj.last_move:
                _, to_pos = draw_board_obj.last_move
                flashing_target = to_pos
                alpha = 200 # 복기 모드에선 살짝 투명하게 강조
        elif draw_board_obj.last_move and elapsed_since_move < 5.0:
            # 마지막 착수 위치 (to_pos)
            _, to_pos = draw_board_obj.last_move
            flashing_target = to_pos
            # 깜빡임 효과 (1초에 2번 깜빡임)
            alpha = int(128 + 127 * math.sin(current_time * math.pi * 4))
        
        # 말 그리기
        for r in range(10):
            for c in range(9):
                piece = draw_board_obj.board[r][c]
                if piece:
                    # 애니메이션 중인 말은 건너뜀 (따로 그림)
                    if not self.review_mode and piece == self.animating_piece:
                        continue
                    
                    if (piece.x, piece.y) == flashing_target:
                        self.draw_piece(piece, alpha=alpha)
                    else:
                        self.draw_piece(piece)
        
        # 애니메이션 중인 말
        if not self.review_mode and self.animating_piece and self.animation:
            pos = self.animation.get_position()
            self.draw_piece(self.animating_piece, pos)
            
        self.draw_ui()
        pygame.display.flip()
