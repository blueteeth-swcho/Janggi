"""
장기 AI 플레이어 (Minimax with Alpha-Beta Pruning & Iterative Deepening)
"""
from typing import List, Tuple, Optional
import random
import time
from janggi_board import JanggiBoard, Player, Piece, PieceType

class AIPlayer:
    """AI 플레이어"""
    
    def __init__(self, player: Player, time_limit: float = 3.0):
        self.player = player
        self.time_limit = time_limit  # 생각 시간 제한 (초)
    
    def should_accept_draw(self, board: JanggiBoard) -> bool:
        """무승부 제안 수락 여부 결정"""
        # 1. 기물이 많이 남지 않았거나, 평가값이 매우 팽팽할 때 수락
        eval_score = board.evaluate(self.player)
        
        # 기물 점수 합계 계산 (왕 제외)
        total_p_score = 0
        for r in range(10):
            for c in range(9):
                p = board.board[r][c]
                if p and p.type != PieceType.KING:
                    total_p_score += 1 # 개수로 단순화 또는 점수로
        
        # 약 40수(한 진영당 20수) 이상 진행되고, 점수 차이가 크지 않을 때
        move_count = len(board.move_history)
        if move_count > 60 and abs(eval_score) < 50:
            return True
            
        # 기물이 너무 적으면 수락 (예: 양사, 양상만 남은 경우 등)
        if total_p_score <= 6: # 양측 합쳐서 기물이 6개 이하
            return True
            
        return False
    
    def get_best_move(self, board: JanggiBoard) -> Optional[Tuple[Tuple[int, int], Tuple[int, int]]]:
        """최적의 수를 반환 (Iterative Deepening)"""
        if board.game_over:
            return None
        
        start_time = time.time()
        best_move = None
        
        # 첫 번째 깊이(1)부터 시작
        depth = 1
        max_depth = 50 # 이론적 최대 깊이 (시간 제한에 걸릴 것임)
        
        # 이전 깊이에서의 베스트 무브를 기억 (해시 테이블 대신 간단히 사용)
        last_iteration_best_move = None
        
        print(f"AI Thinking... (Time Limit: {self.time_limit}s)")
        
        try:
            while True:
                # 시간 초과 확인 (여유 시간 0.5초 남기고 중단 체크는 minimax 내부에서도 함)
                if time.time() - start_time > self.time_limit:
                    break
                    
                print(f"  Searching depth {depth}...")
                current_best_move = self._search_at_depth(board, depth, start_time)
                
                # 시간 내에 완료했으면 결과 업데이트
                if current_best_move:
                    last_iteration_best_move = current_best_move
                    best_move = current_best_move
                elif depth == 1:
                    # 첫 번째 깊이에서도 결과가 없다면 (모든 수가 금지되었거나 시간 초과)
                    # 가능한 첫 번째 유효한 수를 선택
                    all_moves = self._generate_all_moves(board)
                    for m in all_moves:
                        if board.copy().make_move(m[0], m[1]):
                            best_move = m
                            break
                    break
                else:
                    # 시간 초과로 중단된 경우, 이전 깊이의 결과를 사용
                    break
                
                # 충분히 깊게 봤으면 종료 (예: 왕을 잡는 수 발견 등)
                # 여기서는 간단히 깊이 증가
                depth += 1
                if depth > max_depth:
                    break
                    
        except TimeoutError:
            pass # 시간 초과 시 루프 종료
            
        print(f"AI Selected Move: {best_move} (Searched Depth: {depth-1})")
        return best_move

    def _search_at_depth(self, board: JanggiBoard, depth: int, start_time: float) -> Optional[Tuple[Tuple[int, int], Tuple[int, int]]]:
        """특정 깊이에서 검색 수행"""
        best_move = None
        best_value = float('-inf')
        alpha = float('-inf')
        beta = float('inf')
        
        # 모든 가능한 수를 생성
        moves = self._generate_all_moves(board)
        
        # 이동을 평가값으로 정렬 (이동 순서 최적화)
        moves = self._order_moves(board, moves)
        
        for from_pos, to_pos in moves:
            # 시간 체크
            if time.time() - start_time > self.time_limit:
                # 첫 번째 깊이에서는 무조건 하나는 반환해야 함 (금지되지 않은 수 중)
                if depth == 1 and not best_move:
                    # make_move를 시도해서 성공하는 수인지 확인
                    temp_board = board.copy()
                    if temp_board.make_move(from_pos, to_pos):
                        return (from_pos, to_pos)
                    else:
                        print(f"  AI fallback: Move {from_pos}->{to_pos} blocked by rule")
                    continue 
                raise TimeoutError # 상위 루프로 신호 전송

            # 이동 시도
            new_board = board.copy()
            if new_board.make_move(from_pos, to_pos):
                # 상대방의 최선의 수를 고려한 평가
                value = self._minimax(new_board, depth - 1, alpha, beta, False, start_time)
                
                if value > best_value:
                    best_value = value
                    best_move = (from_pos, to_pos)
                
                alpha = max(alpha, best_value)
                if beta <= alpha:
                    break  # Alpha-Beta Pruning
        
        return best_move
    
    def _minimax(self, board: JanggiBoard, depth: int, alpha: float, beta: float, maximizing: bool, start_time: float) -> float:
        """Minimax 알고리즘 with Alpha-Beta Pruning"""
        # 시간 체크 (일정 횟수마다 하거나 깊이가 깊을 때 체크 - 여기서는 매 호출마다 체크하면 느릴 수 있으니 주의)
        # 성능을 위해 매번 체크하지 않고, 타임아웃 예외는 최상위 루프에서 처리하도록 하는게 좋지만
        # 여기서는 안전하게 체크 (노드 방문 수가 많으므로)
        if depth > 1 and (time.time() - start_time > self.time_limit):
            raise TimeoutError

        if depth == 0 or board.game_over:
            # Quiescence Search (정지 탐색)는 복잡하므로 여기서는 단순 평가만
            return board.evaluate(self.player)
        
        if maximizing:
            max_eval = float('-inf')
            moves = self._generate_all_moves(board)
            moves = self._order_moves(board, moves)
            
            if not moves: # 갈 곳이 없으면 (패배 또는 비김)
                return -100000 
                
            for from_pos, to_pos in moves:
                new_board = board.copy()
                if new_board.make_move(from_pos, to_pos):
                    eval_score = self._minimax(new_board, depth - 1, alpha, beta, False, start_time)
                    max_eval = max(max_eval, eval_score)
                    alpha = max(alpha, eval_score)
                    if beta <= alpha:
                        break
            return max_eval
        else:
            min_eval = float('inf')
            moves = self._generate_all_moves(board)
            moves = self._order_moves(board, moves)
            
            if not moves:
                return 100000
                
            for from_pos, to_pos in moves:
                new_board = board.copy()
                if new_board.make_move(from_pos, to_pos):
                    eval_score = self._minimax(new_board, depth - 1, alpha, beta, True, start_time)
                    min_eval = min(min_eval, eval_score)
                    beta = min(beta, eval_score)
                    if beta <= alpha:
                        break
            return min_eval
    
    def _generate_all_moves(self, board: JanggiBoard) -> List[Tuple[Tuple[int, int], Tuple[int, int]]]:
        """현재 플레이어의 모든 가능한 수 생성"""
        moves = []
        pieces = board.get_all_pieces(board.current_player)
        
        for piece in pieces:
            valid_moves = board.get_valid_moves(piece)
            for move in valid_moves:
                moves.append(((piece.x, piece.y), move))
        
        return moves
    
    def _order_moves(self, board: JanggiBoard, moves: List[Tuple[Tuple[int, int], Tuple[int, int]]]) -> List[Tuple[Tuple[int, int], Tuple[int, int]]]:
        """이동을 평가값 순으로 정렬 (이동 순서 최적화 - MVV/LVA)"""
        scored_moves = []
        
        for from_pos, to_pos in moves:
            score = 0
            fx, fy = from_pos
            tx, ty = to_pos
            
            # 상대 말을 잡는 수에 높은 점수 (MVV-LVA: Most Valuable Victim - Least Valuable Aggressor)
            target = board.board[tx][ty]
            if target:
                # 점수판 (JanggiBoard의 점수와 일치시킴)
                piece_values = {
                    'KING': 10000, 
                    'GUARD': 30,
                    'ELEPHANT': 30,
                    'HORSE': 50,
                    'CHARIOT': 130,
                    'CANNON': 70,
                    'SOLDIER': 20,
                }
                victim_value = piece_values.get(target.type.name, 0)
                
                # 공격자 가치 (낮을수록 좋음 - 작은 기물로 큰 기물을 잡는게 이득)
                attacker = board.board[fx][fy]
                attacker_value = piece_values.get(attacker.type.name, 0) if attacker else 0
                
                score += (victim_value * 10 - attacker_value)
            
            # 공격적인 수에 약간의 가산점 (중앙 쪽으로 이동 등)
            # 여기서는 간단히 함
            
            scored_moves.append((score, from_pos, to_pos))
        
        # 점수 순으로 정렬 (높은 점수부터)
        scored_moves.sort(reverse=True, key=lambda x: x[0])
        return [(from_pos, to_pos) for _, from_pos, to_pos in scored_moves]

















