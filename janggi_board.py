"""
장기 게임 보드 및 규칙 구현
"""
from typing import List, Tuple, Optional, Set
from enum import Enum
import random
import time
import os

class PieceType(Enum):
    """장기 말 종류"""
    KING = "王"  # 기본값 (플레이어별로 다르게 표시)
    GUARD = "士"  # 한/초 동일
    ELEPHANT = "象"  # 기본값 (플레이어별로 다르게 표시)
    HORSE = "馬"  # 한/초 동일
    CHARIOT = "車"  # 한/초 동일
    CANNON = "砲"  # 한/초 동일
    SOLDIER = "卒"  # 기본값 (플레이어별로 다르게 표시)
    
    def get_display_char(self, player: 'Player') -> str:
        """플레이어에 따라 다른 문자 반환"""
        if self == PieceType.KING:
            return "漢" if player == Player.HAN else "楚"  # 한나라: 漢, 초나라: 楚
        elif self == PieceType.ELEPHANT:
            return "相" if player == Player.HAN else "象"
        elif self == PieceType.SOLDIER:
            return "兵" if player == Player.HAN else "卒"
        else:
            return self.value

class Player(Enum):
    """플레이어"""
    HAN = "한"  # 한나라 (위쪽, 빨간색)
    CHO = "초"  # 초나라 (아래쪽, 파란색)

class Piece:
    """장기 말"""
    def __init__(self, piece_type: PieceType, player: Player, x: int, y: int):
        self.type = piece_type
        self.player = player
        self.x = x
        self.y = y
    
    def __repr__(self):
        return f"{self.player.value}{self.type.value}({self.x},{self.y})"
    
    def copy(self):
        """말 복사"""
        new_piece = Piece(self.type, self.player, self.x, self.y)
        return new_piece

class JanggiBoard:
    """장기판"""
    
    def __init__(self, skip_init: bool = False):
        self.board = [[None for _ in range(9)] for _ in range(10)]
        self.current_player = Player.CHO  # 사용자가 먼저 시작
        self.game_over = False
        self.winner = None
        self.turn_count = 1
        self.move_history = []
        self.last_move = None  # (from_pos, to_pos) 형식의 마지막 수 정보
        self.position_history = [] # 보드 상태 기록 (3회 반복 금지 룰용)
        self.is_draw = False        # 무승부 여부
        self.initial_state = []     # 초기 말 배치도 저장
        
        if not skip_init:
            self._initialize_board()
    
    def _initialize_board(self):
        """초기 보드 설정"""
        # 랜덤 시드를 os.urandom()으로 설정 (매번 다른 결과를 위해)
        random.seed(int.from_bytes(os.urandom(4), 'big'))
        
        # 차림 종류: [1번열, 2번열, 6번열, 7번열]
        formations = [
            [PieceType.HORSE, PieceType.ELEPHANT, PieceType.ELEPHANT, PieceType.HORSE], # 안상
            [PieceType.ELEPHANT, PieceType.HORSE, PieceType.HORSE, PieceType.ELEPHANT], # 안마
            [PieceType.ELEPHANT, PieceType.HORSE, PieceType.ELEPHANT, PieceType.HORSE], # 왼상
            [PieceType.HORSE, PieceType.ELEPHANT, PieceType.HORSE, PieceType.ELEPHANT]  # 오른상
        ]
        
        # 초나라 (위쪽, 파란색) - AI가 위에서 먼저 시작
        self.board[1][4] = Piece(PieceType.KING, Player.CHO, 1, 4)  # 왕: X자 중앙 (1행 4열)
        self.board[0][3] = Piece(PieceType.GUARD, Player.CHO, 0, 3)  # 사: 0행 3열
        self.board[0][5] = Piece(PieceType.GUARD, Player.CHO, 0, 5)  # 사: 0행 5열
        
        # 초나라 차림 선택
        cho_formation = random.choice(formations)
        cols = [1, 2, 6, 7]
        for i in range(4):
            col = cols[i]
            p_type = cho_formation[i]
            self.board[0][col] = Piece(p_type, Player.CHO, 0, col)
        
        self.board[0][0] = Piece(PieceType.CHARIOT, Player.CHO, 0, 0)
        self.board[0][8] = Piece(PieceType.CHARIOT, Player.CHO, 0, 8)
        self.board[2][1] = Piece(PieceType.CANNON, Player.CHO, 2, 1)
        self.board[2][7] = Piece(PieceType.CANNON, Player.CHO, 2, 7)
        self.board[3][0] = Piece(PieceType.SOLDIER, Player.CHO, 3, 0)
        self.board[3][2] = Piece(PieceType.SOLDIER, Player.CHO, 3, 2)
        self.board[3][4] = Piece(PieceType.SOLDIER, Player.CHO, 3, 4)
        self.board[3][6] = Piece(PieceType.SOLDIER, Player.CHO, 3, 6)
        self.board[3][8] = Piece(PieceType.SOLDIER, Player.CHO, 3, 8)
        
        # 한나라 (아래쪽, 빨간색) - 사용자가 아래에서 수비
        self.board[8][4] = Piece(PieceType.KING, Player.HAN, 8, 4)  # 왕: X자 중앙 (8행 4열)
        self.board[9][3] = Piece(PieceType.GUARD, Player.HAN, 9, 3)  # 사: 9행 3열
        self.board[9][5] = Piece(PieceType.GUARD, Player.HAN, 9, 5)  # 사: 9행 5열
        
        # 한나라 차림 선택
        han_formation = random.choice(formations)
        for i in range(4):
            col = cols[i]
            p_type = han_formation[i]
            self.board[9][col] = Piece(p_type, Player.HAN, 9, col)
        
        self.board[9][0] = Piece(PieceType.CHARIOT, Player.HAN, 9, 0)
        self.board[9][8] = Piece(PieceType.CHARIOT, Player.HAN, 9, 8)
        self.board[7][1] = Piece(PieceType.CANNON, Player.HAN, 7, 1)
        self.board[7][7] = Piece(PieceType.CANNON, Player.HAN, 7, 7)
        self.board[6][0] = Piece(PieceType.SOLDIER, Player.HAN, 6, 0)
        self.board[6][2] = Piece(PieceType.SOLDIER, Player.HAN, 6, 2)
        self.board[6][4] = Piece(PieceType.SOLDIER, Player.HAN, 6, 4)
        self.board[6][6] = Piece(PieceType.SOLDIER, Player.HAN, 6, 6)
        self.board[6][8] = Piece(PieceType.SOLDIER, Player.HAN, 6, 8)
        
        # 초기 상태 저장 (복기용)
        self.initial_state = []
        for r in range(10):
            for c in range(9):
                p = self.board[r][c]
                if p:
                    self.initial_state.append({
                        'type': p.type.name,
                        'player': p.player.name,
                        'x': p.x,
                        'y': p.y
                    })

        # 초기 상태 저장
        self.position_history.append(self.get_state_hash())

    def serialize(self) -> dict:
        """현재 게임 상태를 딕셔너리로 직렬화"""
        return {
            'initial_state': self.initial_state,
            'move_history': [
                {
                    'from_pos': m['from_pos'],
                    'to_pos': m['to_pos'],
                } for m in self.move_history
            ],
            'winner': self.winner.name if self.winner else None,
            'is_draw': self.is_draw
        }

    @classmethod
    def deserialize(cls, data: dict) -> 'JanggiBoard':
        """딕셔너리로부터 보드 복구"""
        board = cls(skip_init=True)
        board.initial_state = data['initial_state']
        
        # 초기 배치 복구
        for p_data in board.initial_state:
            p_type = PieceType[p_data['type']]
            player = Player[p_data['player']]
            x, y = p_data['x'], p_data['y']
            board.board[x][y] = Piece(p_type, player, x, y)
        
        board.position_history.append(board.get_state_hash())
        
        # 이동 내역 수행
        for m_data in data['move_history']:
            from_pos = tuple(m_data['from_pos'])
            to_pos = tuple(m_data['to_pos'])
            board.make_move(from_pos, to_pos, skip_validation=True)
            
        return board
    
    def is_valid_position(self, x: int, y: int) -> bool:
        """유효한 위치인지 확인"""
        return 0 <= x < 10 and 0 <= y < 9
    
    def get_state_hash(self, include_turn: bool = True, player_override: Optional[Player] = None) -> str:
        """현재 보드 상태의 해시값(문자열) 반환 - 3회 반복 금지 룰용"""
        player = player_override if player_override is not None else self.current_player
        # 기물들의 상태를 (행, 열, 타입, 플레이어) 리스트로 생성
        pieces_state = []
        for r in range(10):
            for c in range(9):
                p = self.board[r][c]
                if p:
                    # 기물 정보: 행, 열, 타입(KING, GUARD...), 플레이어(HAN, CHO)
                    pieces_state.append(f"{r}{c}{p.type.name}{p.player.name}")
        
        # 기물 상태 리스트를 하나의 문자열로 결합
        state_hash = "|".join(pieces_state)
        if include_turn:
            state_hash += f"|TURN:{player.name}"
        return state_hash
    
    def is_in_palace(self, x: int, y: int, player: Player) -> bool:
        """궁성 안인지 확인"""
        if player == Player.CHO:
            return 0 <= x <= 2 and 3 <= y <= 5
        else:
            return 7 <= x <= 9 and 3 <= y <= 5
    
    def is_connected_by_palace_line(self, from_pos: Tuple[int, int], to_pos: Tuple[int, int], player: Player) -> bool:
        """두 위치가 궁궐 내 선(X자 또는 +자)으로 연결되어 있는지 확인"""
        fx, fy = from_pos
        tx, ty = to_pos
        
        # 둘 다 궁궐 안에 있어야 함
        if not (self.is_in_palace(fx, fy, player) and self.is_in_palace(tx, ty, player)):
            return False
        
        dx = abs(fx - tx)
        dy = abs(fy - ty)
        
        # 인접한 칸인지 확인 (상하좌우 1칸 또는 대각선 1칸)
        if not ((dx == 1 and dy == 0) or (dx == 0 and dy == 1) or (dx == 1 and dy == 1)):
            return False
        
        # 플레이어별 궁성 내 모든 가능한 선 경로 정의
        if player == Player.CHO:
            # 초나라 궁궐 (위쪽: 0~2행, 3~5열)
            lines = [
                [(0, 3), (1, 4), (2, 5)], # X자 \
                [(0, 5), (1, 4), (2, 3)], # X자 /
                [(0, 4), (1, 4), (2, 4)], # 세로 중앙
                [(1, 3), (1, 4), (1, 5)], # 가로 중앙
                [(0, 3), (1, 3), (2, 3)], # 세로 왼쪽
                [(0, 5), (1, 5), (2, 5)], # 세로 오른쪽
                [(0, 3), (0, 4), (0, 5)], # 가로 위
                [(2, 3), (2, 4), (2, 5)]  # 가로 아래
            ]
        else:  # Player.HAN
            # 한나라 궁궐 (아래쪽: 7~9행, 3~5열)
            lines = [
                [(7, 3), (8, 4), (9, 5)], # X자 \
                [(7, 5), (8, 4), (9, 3)], # X자 /
                [(7, 4), (8, 4), (9, 4)], # 세로 중앙
                [(8, 3), (8, 4), (8, 5)], # 가로 중앙
                [(7, 3), (8, 3), (9, 3)], # 세로 왼쪽
                [(7, 5), (8, 5), (9, 5)], # 세로 오른쪽
                [(7, 3), (7, 4), (7, 5)], # 가로 위
                [(9, 3), (9, 4), (9, 5)]  # 가로 아래
            ]
        
        for line in lines:
            if (fx, fy) in line and (tx, ty) in line:
                return True
        
        return False
    
    def get_valid_moves(self, piece: Piece) -> List[Tuple[int, int]]:
        """말의 유효한 이동 위치 반환"""
        moves = []
        x, y = piece.x, piece.y
        
        if piece.type == PieceType.KING:
            moves = self._get_king_moves(piece)
        elif piece.type == PieceType.GUARD:
            moves = self._get_guard_moves(piece)
        elif piece.type == PieceType.ELEPHANT:
            moves = self._get_elephant_moves(piece)
        elif piece.type == PieceType.HORSE:
            moves = self._get_horse_moves(piece)
        elif piece.type == PieceType.CHARIOT:
            moves = self._get_chariot_moves(piece)
        elif piece.type == PieceType.CANNON:
            moves = self._get_cannon_moves(piece)
        elif piece.type == PieceType.SOLDIER:
            moves = self._get_soldier_moves(piece)
        
        # 자기 말을 잡을 수 없도록 필터링 (상대방 말은 잡을 수 있음)
        valid_moves = []
        for mx, my in moves:
            target = self.board[mx][my]
            # 빈 칸이거나 상대방 말이면 이동 가능 (상대방 말을 잡을 수 있음)
            if target is None or target.player != piece.player:
                valid_moves.append((mx, my))
        
        return valid_moves
    
    def _get_king_moves(self, piece: Piece) -> List[Tuple[int, int]]:
        """왕의 이동 - 궁궐 안에서 선이 그어진 방향으로 한 칸씩만 이동 가능"""
        moves = []
        x, y = piece.x, piece.y
        
        # 궁궐 안에 있어야 함
        if not self.is_in_palace(x, y, piece.player):
            return moves
        
        # 궁궐 내 모든 위치를 확인하여 선으로 연결된 인접한 칸(한 칸)만 추가
        if piece.player == Player.CHO:
            # 초나라 궁궐: (0,3), (0,4), (0,5), (1,3), (1,4), (1,5), (2,3), (2,4), (2,5)
            palace_positions = [
                (0, 3), (0, 4), (0, 5),
                (1, 3), (1, 4), (1, 5),
                (2, 3), (2, 4), (2, 5)
            ]
        else:  # Player.HAN
            # 한나라 궁궐: (7,3), (7,4), (7,5), (8,3), (8,4), (8,5), (9,3), (9,4), (9,5)
            palace_positions = [
                (7, 3), (7, 4), (7, 5),
                (8, 3), (8, 4), (8, 5),
                (9, 3), (9, 4), (9, 5)
            ]
        
        # 선이 그어진 방향으로 한 칸씩만 이동 가능
        for nx, ny in palace_positions:
            # 인접한 칸인지 확인 (상하좌우 1칸 또는 대각선 1칸)
            dx = abs(nx - x)
            dy = abs(ny - y)
            
            # 한 칸씩만 이동 가능
            if not ((dx == 1 and dy == 0) or (dx == 0 and dy == 1) or (dx == 1 and dy == 1)):
                continue
            
            # 선으로 연결되어 있는지 확인 (X자 또는 +자 경로)
            if self.is_connected_by_palace_line((x, y), (nx, ny), piece.player):
                moves.append((nx, ny))
        
        return moves
    
    def _get_guard_moves(self, piece: Piece) -> List[Tuple[int, int]]:
        """사의 이동 - 궁궐 안에서 선이 그어진 방향으로 한 칸씩만 이동 가능"""
        # 사는 왕과 동일한 이동 규칙: 궁궐 안에서 선이 그어진 방향으로 한 칸씩만 이동
        return self._get_king_moves(piece)
    
    def _get_elephant_moves(self, piece: Piece) -> List[Tuple[int, int]]:
        """상의 이동 - 동서남북 한 칸 이동 후 그 방향에서 대각선으로 2칸 이동 (이동 경로에 말이 있으면 안됨)"""
        moves = []
        x, y = piece.x, piece.y
        # 상은 동서남북(상하좌우) 중 한 방향으로 1칸 이동 후 그 방향에서 대각선으로 2칸 이동
        # 동서남북 방향: 위(-1,0), 아래(1,0), 왼쪽(0,-1), 오른쪽(0,1)
        straight_directions = [(-1, 0), (1, 0), (0, -1), (0, 1)]
        
        for straight_dx, straight_dy in straight_directions:
            # 동서남북으로 1칸 이동한 위치
            first_x, first_y = x + straight_dx, y + straight_dy
            
            # 첫 번째 위치가 유효한지 확인
            if not self.is_valid_position(first_x, first_y):
                continue
            
            # 첫 번째 위치에 말이 있으면 이동 불가
            if self.board[first_x][first_y] is not None:
                continue
            
            # 그 방향에서 대각선으로 2칸 이동
            # 동서남북 방향에서 대각선은 두 가지 가능
            # 예: 위로 1칸 후 -> 좌상(-1,-1) 또는 우상(-1,1)으로 2칸
            # 예: 아래로 1칸 후 -> 좌하(1,-1) 또는 우하(1,1)으로 2칸
            # 예: 왼쪽으로 1칸 후 -> 좌상(-1,-1) 또는 좌하(1,-1)으로 2칸
            # 예: 오른쪽으로 1칸 후 -> 우상(-1,1) 또는 우하(1,1)으로 2칸
            
            # 대각선 방향 결정: 직선 방향과 대각선 방향의 행/열 성분이 같은 방향
            if straight_dx == -1:  # 위로
                diagonal_dirs = [(-1, -1), (-1, 1)]  # 좌상, 우상
            elif straight_dx == 1:  # 아래로
                diagonal_dirs = [(1, -1), (1, 1)]  # 좌하, 우하
            elif straight_dy == -1:  # 왼쪽으로
                diagonal_dirs = [(-1, -1), (1, -1)]  # 좌상, 좌하
            else:  # 오른쪽으로 (straight_dy == 1)
                diagonal_dirs = [(-1, 1), (1, 1)]  # 우상, 우하
            
            for diag_dx, diag_dy in diagonal_dirs:
                # 대각선 중간점 확인 (1칸 이동한 위치)
                mid_x, mid_y = first_x + diag_dx, first_y + diag_dy
                
                # 중간 위치가 유효한지 확인
                if not self.is_valid_position(mid_x, mid_y):
                    continue
                
                # 중간에 말이 있으면 이동 불가
                if self.board[mid_x][mid_y] is not None:
                    continue
                
                # 대각선 2칸 이동한 최종 위치
                final_x, final_y = first_x + diag_dx * 2, first_y + diag_dy * 2
                
                # 최종 위치가 유효한지 확인
                if not self.is_valid_position(final_x, final_y):
                    continue
                
                # 최종 위치에 말이 있으면 이동 불가 (상대 말을 잡을 수는 있지만, 여기서는 get_valid_moves에서 처리)
                
                # 상은 강 제한 없이 어느 쪽이든 이동 가능
                moves.append((final_x, final_y))
        
        return moves
    
    def _get_horse_moves(self, piece: Piece) -> List[Tuple[int, int]]:
        """마의 이동"""
        moves = []
        x, y = piece.x, piece.y
        # 마는 8방향 이동 (일직선 1칸 + 대각선 1칸)
        directions = [
            (-2, -1), (-2, 1), (2, -1), (2, 1),
            (-1, -2), (-1, 2), (1, -2), (1, 2)
        ]
        
        for dx, dy in directions:
            nx, ny = x + dx, y + dy
            if not self.is_valid_position(nx, ny):
                continue
            
            # 중간 위치 확인 (말이 막히면 안됨)
            if abs(dx) == 2:
                mid_x, mid_y = x + dx // 2, y
            else:
                mid_x, mid_y = x, y + dy // 2
            
            if self.board[mid_x][mid_y] is not None:
                continue
            
            moves.append((nx, ny))
        
        return moves
    
    def _get_chariot_moves(self, piece: Piece) -> List[Tuple[int, int]]:
        """차의 이동 - 직선으로 끝까지 이동, 궁궐 안에서는 선(X자, +자)을 따라 이동 가능"""
        moves = []
        x, y = piece.x, piece.y
        
        # 기본 직선 방향 (상하좌우)
        directions = [(-1, 0), (1, 0), (0, -1), (0, 1)]
        
        for dx, dy in directions:
            for i in range(1, 10):
                nx, ny = x + dx * i, y + dy * i
                if not self.is_valid_position(nx, ny):
                    break
                
                if self.board[nx][ny] is not None:
                    moves.append((nx, ny))  # 상대 말을 잡을 수 있음
                    break
                
                moves.append((nx, ny))
        
        # 궁궐 안에 있으면 선(X자, +자)을 따라 이동 가능
        in_own_palace = self.is_in_palace(x, y, piece.player)
        in_opponent_palace = False
        opponent_player = None
        
        if piece.player == Player.HAN:
            opponent_player = Player.CHO
            in_opponent_palace = self.is_in_palace(x, y, opponent_player)
        else:
            opponent_player = Player.HAN
            in_opponent_palace = self.is_in_palace(x, y, opponent_player)
        
        if in_own_palace or in_opponent_palace:
            palace_owner = piece.player if in_own_palace else opponent_player
            
            if palace_owner == Player.CHO:
                # 초나라 궁궐 (위쪽: 0~2행)의 X자 경로
                x_line1 = [(0, 3), (1, 4), (2, 5)]
                x_line2 = [(0, 5), (1, 4), (2, 3)]
                # +자 경로
                vertical_line = [(0, 4), (1, 4), (2, 4)]
                horizontal_line = [(1, 3), (1, 4), (1, 5)]
                
                # X자 경로를 따라 이동
                for x_line in [x_line1, x_line2]:
                    if (x, y) in x_line:
                        for target_pos in x_line:
                            if target_pos != (x, y):
                                if self._can_chariot_move_along_line((x, y), target_pos):
                                    if target_pos not in moves:
                                        moves.append(target_pos)
                
                # +자 세로선을 따라 이동
                if (x, y) in vertical_line:
                    for target_pos in vertical_line:
                        if target_pos != (x, y):
                            if self._can_chariot_move_along_line((x, y), target_pos):
                                if target_pos not in moves:
                                    moves.append(target_pos)
                
                # +자 가로선을 따라 이동
                if (x, y) in horizontal_line:
                    for target_pos in horizontal_line:
                        if target_pos != (x, y):
                            if self._can_chariot_move_along_line((x, y), target_pos):
                                if target_pos not in moves:
                                    moves.append(target_pos)
            else:  # Player.HAN
                # 한나라 궁궐 (아래쪽: 7~9행)의 X자 경로
                x_line1 = [(7, 3), (8, 4), (9, 5)]
                x_line2 = [(7, 5), (8, 4), (9, 3)]
                # +자 경로
                vertical_line = [(7, 4), (8, 4), (9, 4)]
                horizontal_line = [(8, 3), (8, 4), (8, 5)]
                
                # X자 경로를 따라 이동
                for x_line in [x_line1, x_line2]:
                    if (x, y) in x_line:
                        for target_pos in x_line:
                            if target_pos != (x, y):
                                if self._can_chariot_move_along_line((x, y), target_pos):
                                    if target_pos not in moves:
                                        moves.append(target_pos)
                
                # +자 세로선을 따라 이동
                if (x, y) in vertical_line:
                    for target_pos in vertical_line:
                        if target_pos != (x, y):
                            if self._can_chariot_move_along_line((x, y), target_pos):
                                if target_pos not in moves:
                                    moves.append(target_pos)
                
                # +자 가로선을 따라 이동
                if (x, y) in horizontal_line:
                    for target_pos in horizontal_line:
                        if target_pos != (x, y):
                            if self._can_chariot_move_along_line((x, y), target_pos):
                                if target_pos not in moves:
                                    moves.append(target_pos)
                
                # +자 세로선을 따라 이동
                if (x, y) in vertical_line:
                    for target_pos in vertical_line:
                        if target_pos != (x, y):
                            if self._can_chariot_move_along_line((x, y), target_pos):
                                if target_pos not in moves:
                                    moves.append(target_pos)
                
                # +자 가로선을 따라 이동
                if (x, y) in horizontal_line:
                    for target_pos in horizontal_line:
                        if target_pos != (x, y):
                            if self._can_chariot_move_along_line((x, y), target_pos):
                                if target_pos not in moves:
                                    moves.append(target_pos)
        
        return moves
    
    def _can_chariot_move_along_line(self, from_pos: Tuple[int, int], to_pos: Tuple[int, int]) -> bool:
        """차가 선을 따라 이동할 수 있는지 확인 (중간에 말이 있으면 이동 불가)"""
        fx, fy = from_pos
        tx, ty = to_pos
        
        # 방향 계산
        dx = tx - fx
        dy = ty - fy
        
        # 대각선인 경우
        if abs(dx) == abs(dy) and abs(dx) > 0:
            step_x = dx // abs(dx)
            step_y = dy // abs(dy)
        # 직선인 경우
        elif dx == 0 and dy != 0:
            step_x = 0
            step_y = dy // abs(dy)
        elif dy == 0 and dx != 0:
            step_x = dx // abs(dx)
            step_y = 0
        else:
            return False
        
        # 중간 경로 확인 (중간에 말이 있으면 이동 불가)
        distance = max(abs(dx), abs(dy))
        for i in range(1, distance):
            check_x = fx + step_x * i
            check_y = fy + step_y * i
            
            if not self.is_valid_position(check_x, check_y):
                return False
            
            if self.board[check_x][check_y] is not None:
                return False  # 중간에 말이 있으면 이동 불가
        
        return True
    
    def _get_cannon_moves(self, piece: Piece) -> List[Tuple[int, int]]:
        """포의 이동 - 반드시 말 하나를 건너뛰고 그 다음 위치로 이동 (포는 포를 건너뛰거나 잡을 수 없음)
        선이 그어진 경로(격자선)를 따라 이동: 직선(상하좌우) 및 궁궐 내의 X자, +자 선"""
        moves = []
        x, y = piece.x, piece.y
        
        # 기본 직선 방향 (상하좌우) - 격자선을 따라 이동
        straight_directions = [(-1, 0), (1, 0), (0, -1), (0, 1)]
        
        for dx, dy in straight_directions:
            found_piece = False
            for i in range(1, 10):
                nx, ny = x + dx * i, y + dy * i
                if not self.is_valid_position(nx, ny):
                    break
                
                if self.board[nx][ny] is not None:
                    if not found_piece:
                        # 첫 번째 말을 만남 (건너뛰어야 함)
                        first_piece = self.board[nx][ny]
                        # 포는 포를 건너뛸 수 없음
                        if first_piece.type == PieceType.CANNON:
                            break  # 포를 만나면 이 방향으로 이동 불가
                        found_piece = True
                    else:
                        # 두 번째 말을 만남
                        second_piece = self.board[nx][ny]
                        # 포는 다른 포를 잡을 수 없음
                        if second_piece.type == PieceType.CANNON:
                            break  # 포를 잡을 수 없음
                        # 포가 아닌 다른 말은 잡을 수 있음
                        moves.append((nx, ny))
                        break
                else:
                    # 빈 칸
                    if found_piece:
                        # 말을 건너뛴 후에는 빈 칸으로 이동 가능
                        moves.append((nx, ny))
                    # 말을 건너뛰기 전에는 빈 칸으로 이동 불가
        
        # 궁궐 내에서 X자, +자 선을 따라 이동 가능
        in_own_palace = self.is_in_palace(x, y, piece.player)
        opponent_player = Player.CHO if piece.player == Player.HAN else Player.HAN
        in_opponent_palace = self.is_in_palace(x, y, opponent_player)
        
        if in_own_palace or in_opponent_palace:
            palace_owner = piece.player if in_own_palace else opponent_player
            
            if palace_owner == Player.CHO:
                # 초나라 궁궐 (위쪽: 0~2행)
                # (0,3)-(1,4)-(2,5) 경로
                x_line1 = [(0, 3), (1, 4), (2, 5)]
                if (x, y) in x_line1:
                    for target_pos in x_line1:
                        if target_pos != (x, y):
                            if self._can_cannon_jump_along_line((x, y), target_pos, piece.player):
                                if target_pos not in moves:
                                    moves.append(target_pos)
                # (0,5)-(1,4)-(2,3) 경로
                x_line2 = [(0, 5), (1, 4), (2, 3)]
                if (x, y) in x_line2:
                    for target_pos in x_line2:
                        if target_pos != (x, y):
                            if self._can_cannon_jump_along_line((x, y), target_pos, piece.player):
                                if target_pos not in moves:
                                    moves.append(target_pos)
                # +자 세로선: (0,4)-(1,4)-(2,4)
                if y == 4 and 0 <= x <= 2:
                    for nx in [0, 1, 2]:
                        if nx != x:
                            if self._can_cannon_jump_along_line((x, y), (nx, 4), piece.player):
                                if (nx, 4) not in moves:
                                    moves.append((nx, 4))
                # +자 가로선: (1,3)-(1,4)-(1,5)
                if x == 1 and 3 <= y <= 5:
                    for ny in [3, 4, 5]:
                        if ny != y:
                            if self._can_cannon_jump_along_line((x, y), (1, ny), piece.player):
                                if (1, ny) not in moves:
                                    moves.append((1, ny))
            else:  # Player.HAN
                # 한나라 궁궐 (아래쪽: 7~9행)
                # (7,3)-(8,4)-(9,5) 경로
                x_line1 = [(7, 3), (8, 4), (9, 5)]
                if (x, y) in x_line1:
                    for target_pos in x_line1:
                        if target_pos != (x, y):
                            if self._can_cannon_jump_along_line((x, y), target_pos, piece.player):
                                if target_pos not in moves:
                                    moves.append(target_pos)
                # (7,5)-(8,4)-(9,3) 경로
                x_line2 = [(7, 5), (8, 4), (9, 3)]
                if (x, y) in x_line2:
                    for target_pos in x_line2:
                        if target_pos != (x, y):
                            if self._can_cannon_jump_along_line((x, y), target_pos, piece.player):
                                if target_pos not in moves:
                                    moves.append(target_pos)
                # +자 세로선: (7,4)-(8,4)-(9,4)
                if y == 4 and 7 <= x <= 9:
                    for nx in [7, 8, 9]:
                        if nx != x:
                            if self._can_cannon_jump_along_line((x, y), (nx, 4), piece.player):
                                if (nx, 4) not in moves:
                                    moves.append((nx, 4))
                # +자 가로선: (8,3)-(8,4)-(8,5)
                if x == 8 and 3 <= y <= 5:
                    for ny in [3, 4, 5]:
                        if ny != y:
                            if self._can_cannon_jump_along_line((x, y), (8, ny), piece.player):
                                if (8, ny) not in moves:
                                    moves.append((8, ny))
        
        return moves
    
    def _can_cannon_jump_along_line(self, from_pos: Tuple[int, int], to_pos: Tuple[int, int], player: Player) -> bool:
        """포가 선을 따라 말을 건너뛰어 이동할 수 있는지 확인"""
        fx, fy = from_pos
        tx, ty = to_pos
        
        # 같은 위치는 불가능
        if fx == tx and fy == ty:
            return False
        
        # 방향 계산
        dx = tx - fx
        dy = ty - fy
        
        # 대각선인 경우
        if abs(dx) == abs(dy) and abs(dx) > 0:
            step_x = dx // abs(dx)
            step_y = dy // abs(dy)
        # 직선인 경우
        elif dx == 0 and dy != 0:
            step_x = 0
            step_y = dy // abs(dy)
        elif dy == 0 and dx != 0:
            step_x = dx // abs(dx)
            step_y = 0
        else:
            return False
        
        # 경로상의 말 개수 확인
        found_piece = False
        distance = max(abs(dx), abs(dy))
        
        for i in range(1, distance):
            check_x = fx + step_x * i
            check_y = fy + step_y * i
            
            if not self.is_valid_position(check_x, check_y):
                return False
            
            if self.board[check_x][check_y] is not None:
                piece_at_pos = self.board[check_x][check_y]
                if not found_piece:
                    # 첫 번째 말을 만남 (건너뛰어야 함)
                    if piece_at_pos.type == PieceType.CANNON:
                        return False  # 포는 포를 건너뛸 수 없음
                    found_piece = True
                else:
                    # 두 번째 말을 만남 (이미 말을 건너뛰었으므로 더 이상 이동 불가)
                    return False
        
        # 목적지 확인
        if not self.is_valid_position(tx, ty):
            return False
        
        target = self.board[tx][ty]
        if target is not None:
            # 목적지에 말이 있는 경우
            if not found_piece:
                return False  # 말을 건너뛰지 않았으므로 이동 불가
            if target.type == PieceType.CANNON:
                return False  # 포는 포를 잡을 수 없음
        else:
            # 목적지가 빈 칸인 경우
            if not found_piece:
                return False  # 말을 건너뛰지 않았으므로 빈 칸으로 이동 불가
        
        return True
    
    def _get_soldier_moves(self, piece: Piece) -> List[Tuple[int, int]]:
        """졸의 이동 - 앞과 옆 방향으로 이동, 궁궐에 들어가면 선이 그어진 대각선 방향으로도 이동 가능"""
        moves = []
        x, y = piece.x, piece.y
        
        # 일반 졸의 이동: 앞과 옆 방향 (항상 가능, 승급 여부와 관계없이)
        if piece.player == Player.CHO:
            # 초나라 졸: 앞(아래), 좌, 우로 이동 가능
            if x < 9:
                moves.append((x + 1, y))  # 앞(아래)
            if y > 0:
                moves.append((x, y - 1))  # 왼쪽
            if y < 8:
                moves.append((x, y + 1))  # 오른쪽
        else:  # Player.HAN
            # 한나라 졸: 앞(위), 좌, 우로 이동 가능
            if x > 0:
                moves.append((x - 1, y))  # 앞(위)
            if y > 0:
                moves.append((x, y - 1))  # 왼쪽
            if y < 8:
                moves.append((x, y + 1))  # 오른쪽
        
        # 궁궐에 들어가면 선이 그어진 대각선 방향으로 끝까지 이동 가능 (일반 이동에 추가)
        # 자신의 궁궐 또는 상대방 궁궐 모두 가능
        in_own_palace = self.is_in_palace(x, y, piece.player)
        in_opponent_palace = False
        opponent_player = None
        
        if piece.player == Player.HAN:
            # 한나라 졸이면 상대방은 초나라
            opponent_player = Player.CHO
            in_opponent_palace = self.is_in_palace(x, y, opponent_player)
        else:  # Player.CHO
            # 초나라 졸이면 상대방은 한나라
            opponent_player = Player.HAN
            in_opponent_palace = self.is_in_palace(x, y, opponent_player)
        
        if in_own_palace or in_opponent_palace:
            # 궁궐 내에서 선이 그어진 대각선 경로를 따라 끝까지 이동 가능
            # X자 대각선 경로 확인
            palace_owner = piece.player if in_own_palace else opponent_player
            
            if palace_owner == Player.CHO:
                # 초나라 궁궐의 X자 경로 (위쪽)
                x_line1 = [(0, 3), (1, 4), (2, 5)]
                x_line2 = [(0, 5), (1, 4), (2, 3)]
            else:  # Player.HAN
                # 한나라 궁궐의 X자 경로 (아래쪽)
                x_line1 = [(7, 3), (8, 4), (9, 5)]
                x_line2 = [(7, 5), (8, 4), (9, 3)]
            
            # 현재 위치가 X자 경로에 있는지 확인하고, 경로를 따라 전진 방향으로만 이동 가능한 위치 추가
            for x_line in [x_line1, x_line2]:
                if (x, y) in x_line:
                    for nx, ny in x_line:
                        if (nx, ny) != (x, y):
                            # 초나라는 x 증가 방향(아래)으로만, 한나라는 x 감소 방향(위)으로만 대각선 이동 가능
                            is_forward = (nx > x) if piece.player == Player.CHO else (nx < x)
                            if not is_forward:
                                continue
                                
                            # 현재 위치에서 목적지까지 경로 확인
                            start_idx = x_line.index((x, y))
                            end_idx = x_line.index((nx, ny))
                            step = 1 if end_idx > start_idx else -1
                            
                            # 중간 경로 확인
                            can_move = True
                            for i in range(start_idx + step, end_idx, step):
                                mid_pos = x_line[i]
                                if self.board[mid_pos[0]][mid_pos[1]] is not None:
                                    can_move = False
                                    break
                            
                            if can_move:
                                if (nx, ny) not in moves:
                                    moves.append((nx, ny))
        
        return moves
    
    def make_move(self, from_pos: Tuple[int, int], to_pos: Tuple[int, int], skip_validation: bool = False) -> bool:
        """이동 수행"""
        # 게임이 종료되었으면 이동 불가 (강제 이동 제외)
        if self.game_over and not skip_validation:
            return False
        
        fx, fy = from_pos
        tx, ty = to_pos
        
        if not self.is_valid_position(fx, fy) or not self.is_valid_position(tx, ty):
            return False
        
        piece = self.board[fx][fy]
        if piece is None:
            return False
            
        if not skip_validation:
            if piece.player != self.current_player:
                return False
            
            valid_moves = self.get_valid_moves(piece)
            if (tx, ty) not in valid_moves:
                return False
            
        if not skip_validation:
            # --- 3회 반복 금지 룰 체크 (초나라, 한나라 공통 적용) ---
            # 가상 이동으로 다음 상태의 해시값 계산 (기물 배치만으로 체크하여 공정성 확보)
            captured = self.board[tx][ty]
            self.board[tx][ty] = piece
            self.board[fx][fy] = None
            old_x, old_y = piece.x, piece.y
            piece.x, piece.y = tx, ty
            
            # 보드 기물 배치만으로 반복 횟수 확인 (턴 정보 제외)
            # 턴 정보를 포함하면 특정 상황에서 한 플레이어에게만 불리하게 작용할 수 있음
            next_state_pos_only = self.get_state_hash(include_turn=False)
            
            # 지금까지의 이력에서도 턴을 제하고 기물 배치만 있는 상태들 추출
            # (position_history에는 턴 포함 해시가 저장되어 있으므로 변환해서 체크)
            pos_only_history = [h.split("|TURN:")[0] for h in self.position_history]
            repetition_count = pos_only_history.count(next_state_pos_only)
            
            # 원상 복구
            piece.x, piece.y = old_x, old_y
            self.board[fx][fy] = piece
            self.board[tx][ty] = captured
            
            if repetition_count >= 2:
                # 3번째 같은 배치가 발생하는 수이므로 금지
                # print(f"DEBUG: Move {from_pos}->{to_pos} blocked for {self.current_player} (State count: {repetition_count})")
                return False
            # ---------------------------
        
        # 이동 기록 (되돌리기용)
        captured = self.board[tx][ty]
        
        # 이동 기록 저장
        self.move_history.append({
            'from_pos': from_pos,
            'to_pos': to_pos,
            'captured': captured,
            'piece': piece,
            'previous_player': self.current_player,
            'previous_game_over': self.game_over,
            'previous_winner': self.winner,
            'moved_by': self.current_player  # 누가 이동했는지 기록
        })
        
        # 말 이동
        self.board[tx][ty] = piece
        self.board[fx][fy] = None
        piece.x, piece.y = tx, ty
        self.last_move = (from_pos, to_pos)  # 마지막 이동 정보 업데이트
        
        # 이동 후 상태를 기록 (3회 반복 체크용)
        # 단, 플레이어가 변경된 후의 상태를 기록해야 하므로 turn 변경 후 기록
        
        # 게임 종료 체크 (왕을 잡았는지 확인)
        self._check_game_over()
        
        # 게임이 종료되지 않았을 때만 턴 변경
        if not self.game_over:
            self.current_player = Player.CHO if self.current_player == Player.HAN else Player.HAN
        
        # 새 상태 기록
        self.position_history.append(self.get_state_hash())
        
        return True
    
    def undo_move(self, player: Optional[Player] = None) -> bool:
        """직전 한 수 되돌리기"""
        if not self.move_history:
            return False
        
        # 마지막 한 수만 되돌리기
        last_move = self.move_history.pop()
        
        from_pos = last_move['from_pos']
        to_pos = last_move['to_pos']
        captured = last_move['captured']
        piece = last_move['piece']
        
        # 말 되돌리기
        fx, fy = from_pos
        tx, ty = to_pos
        
        self.board[fx][fy] = piece
        self.board[tx][ty] = captured
        piece.x, piece.y = fx, fy
        
        # 잡힌 말 복원
        if captured:
            captured.x, captured.y = tx, ty
            
        # 마지막 수 복원
        if len(self.move_history) > 0:
            last = self.move_history[-1]
            self.last_move = (last['from_pos'], last['to_pos']) 
        else:
            self.last_move = None
            
        self.current_player = last_move['previous_player']
        self.game_over = last_move['previous_game_over']
        self.winner = last_move['previous_winner']
        
        # 상태 기록에서도 제거
        if self.position_history:
            self.position_history.pop()
        
        # 게임 종료 상태 재확인
        self._check_game_over()
        
        return True
    
    def declare_draw(self):
        """무승부 선언"""
        self.game_over = True
        self.winner = None
        self.is_draw = True
    
    def _check_game_over(self):
        """게임 종료 체크"""
        # 왕이 잡혔는지 확인
        han_king = None
        cho_king = None
        
        for row in self.board:
            for piece in row:
                if piece and piece.type == PieceType.KING:
                    if piece.player == Player.HAN:
                        han_king = piece
                    else:
                        cho_king = piece
        
        if han_king is None:
            self.game_over = True
            self.winner = Player.CHO
        elif cho_king is None:
            self.game_over = True
            self.winner = Player.HAN
    
    def copy(self):
        """보드 복사 (빠르게)"""
        new_board = JanggiBoard(skip_init=True)
        new_board.board = [[None for _ in range(9)] for _ in range(10)]
        new_board.current_player = self.current_player
        new_board.game_over = self.game_over
        new_board.winner = self.winner
        new_board.is_draw = self.is_draw
        new_board.position_history = self.position_history[:] # 이력 복사 (3회 반복 체크용)
        
        for i in range(10):
            for j in range(9):
                if self.board[i][j]:
                    new_board.board[i][j] = self.board[i][j].copy()
        
        return new_board
    
    def get_all_pieces(self, player: Player) -> List[Piece]:
        """플레이어의 모든 말 반환"""
        pieces = []
        for row in self.board:
            for piece in row:
                if piece and piece.player == player:
                    pieces.append(piece)
        return pieces
    
    def evaluate(self, player: Player) -> float:
        """보드 평가 (AI용)"""
        if self.game_over:
            if self.winner == player:
                return 1000000.0  # 승리!
            elif self.winner is not None:
                return -1000000.0 # 패배!
            else:
                return 0.0 # 무승부 (장기에서는 드물지만)
        
        # 점수 체계 개선
        piece_values = {
            PieceType.KING: 0,  # 왕은 점수 계산에서 제외 (잡히면 끝이므로)
            PieceType.GUARD: 30,
            PieceType.ELEPHANT: 30,
            PieceType.HORSE: 50,
            PieceType.CANNON: 70,
            PieceType.CHARIOT: 130,
            PieceType.SOLDIER: 20,
        }
        
        score = 0
        
        # 1. 기물 점수 및 위치 가산점
        for row in range(10):
            for col in range(9):
                piece = self.board[row][col]
                if piece:
                    # 기본 기물 점수
                    value = piece_values[piece.type]
                    
                    # 위치 가산점 (중앙 제어 및 수비)
                    position_bonus = 0
                    
                    # 왕과 사의 궁성 내 위치 가산점 (안정적인 형태 선호)
                    if piece.type == PieceType.GUARD:
                        # 사가 궁성 중앙에 있으면 좋음
                        if (row == 1 and col == 4) or (row == 8 and col == 4):
                            position_bonus += 5
                    
                    # 졸이 상대 진영으로 전진하면 가산점
                    if piece.type == PieceType.SOLDIER:
                        if piece.player == Player.CHO:
                            if row >= 5: # 상대 진영
                                position_bonus += 5
                        else: # HAN
                            if row <= 4: # 상대 진영
                                position_bonus += 5
                                
                    # 차가 상대 진영 깊숙이 있거나 중앙에 있으면 가산점
                    if piece.type == PieceType.CHARIOT:
                        if col == 4: # 중앙열
                            position_bonus += 5
                    
                    # 최종 점수 반영
                    if piece.player == player:
                        score += (value + position_bonus)
                    else:
                        score -= (value + position_bonus)

        # 2. 기동성 점수 (가능한 수의 개수) - 너무 무거울 수 있으므로 간단히 함
        # AI가 복잡한 수읽기를 할 때 유리함
        # current_mobility = len(self.get_all_valid_moves(player))
        # opponent = Player.HAN if player == Player.CHO else Player.CHO
        # opponent_mobility = len(self.get_all_valid_moves(opponent))
        # score += (current_mobility - opponent_mobility) * 0.1
        
        return score
    
    def is_in_check(self, player: Player) -> bool:
        """해당 플레이어의 왕이 공격받고 있는지(장군) 확인"""
        # 1. 왕의 위치 찾기
        king_pos = None
        for r in range(10):
            for c in range(9):
                p = self.board[r][c]
                if p and p.type == PieceType.KING and p.player == player:
                    king_pos = (r, c)
                    break
            if king_pos:
                break
        
        if not king_pos:
            return False # 왕이 없으면 (이미 잡힌 경우 등)
            
        # 2. 상대방의 모든 기물이 왕의 위치로 이동 가능한지 확인
        opponent = Player.HAN if player == Player.CHO else Player.CHO
        for r in range(10):
            for c in range(9):
                p = self.board[r][c]
                if p and p.player == opponent:
                    # get_valid_moves는 보통 상대방 기물을 잡는 것도 포함하므로
                    # 왕의 위치가 포함되는지 확인
                    if king_pos in self.get_valid_moves(p):
                        return True
        return False

    def is_piece_under_attack(self, player: Player, piece_type: PieceType) -> bool:
        """해당 플레이어의 특정 기물이 공격받고 있는지 확인"""
        target_positions = []
        for r in range(10):
            for c in range(9):
                p = self.board[r][c]
                if p and p.type == piece_type and p.player == player:
                    target_positions.append((r, c))
        
        if not target_positions:
            return False
            
        opponent = Player.HAN if player == Player.CHO else Player.CHO
        for r in range(10):
            for c in range(9):
                p = self.board[r][c]
                if p and p.player == opponent:
                    valid_moves = self.get_valid_moves(p)
                    for target_pos in target_positions:
                        if target_pos in valid_moves:
                            return True
        return False

