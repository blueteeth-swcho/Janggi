#!/usr/bin/env python3
"""
장기 게임 메인 파일
"""
import sys
import os

# Python 경로 확인 및 추가
python_paths = [
    "/Library/Frameworks/Python.framework/Versions/3.13/bin",
    "/usr/local/bin",
    "/usr/bin",
]
for path in python_paths:
    if path not in os.environ.get("PATH", ""):
        os.environ["PATH"] = path + ":" + os.environ.get("PATH", "")

import pygame
import sys
import time
from typing import Tuple, Optional
from janggi_board import JanggiBoard, Player
from janggi_gui import JanggiGUI
from ai_player import AIPlayer
import json
import datetime
import subprocess
import asyncio


class JanggiGame:
    """장기 게임 메인 클래스"""
    
    def __init__(self):
        self.board = JanggiBoard()
        self.gui = JanggiGUI(self.board)
        self.ai = AIPlayer(Player.CHO, time_limit=5.0)  # AI는 초나라 (아래쪽) - 먼저 시작
        self.human_player = Player.HAN  # 사용자는 한나라 (위쪽)
        self.ai_thinking = False
        self.ai_move_pending = None
        self.stats_file = "stats.json"
        self.wins = 0
        self.draws = 0
        self.losses = 0
        self.game_recorded = False
        self.load_stats()
        self.update_gui_stats()

    def load_stats(self):
        """통계 로드"""
        if os.path.exists(self.stats_file):
            try:
                with open(self.stats_file, 'r') as f:
                    data = json.load(f)
                    self.wins = data.get('wins', 0)
                    self.draws = data.get('draws', 0)
                    self.losses = data.get('losses', 0)
                    # 하위 호환성: total_games가 있고 losses가 없으면 계산
                    if 'total_games' in data and 'losses' not in data:
                        total = data.get('total_games', 0)
                        self.losses = max(0, total - self.wins - self.draws)
            except Exception as e:
                print(f"Failed to load stats: {e}")

    def save_stats(self):
        """통계 저장"""
        try:
            with open(self.stats_file, 'w') as f:
                json.dump({
                    'wins': self.wins,
                    'draws': self.draws,
                    'losses': self.losses
                }, f)
        except Exception as e:
            print(f"Failed to save stats: {e}")

    def update_gui_stats(self):
        """GUI에 승률 업데이트"""
        self.gui.win_rate_str = f"{self.wins}승 {self.draws}무 {self.losses}패"

    def record_game_result(self, human_won: bool, is_draw: bool = False):
        """게임 결과 기록"""
        if not self.game_recorded:
            if is_draw:
                self.draws += 1
            elif human_won:
                self.wins += 1
            else:
                self.losses += 1
            self.save_stats()
            self.update_gui_stats()
            self.game_recorded = True

    def restart_game(self):
        """게임 재시작"""
        self.board = JanggiBoard()
        self.gui.board = self.board
        self.gui.selected_piece = None
        self.gui.valid_moves = []
        self.gui.animation = None
        self.gui.animating_piece = None
        self.gui.last_move_time = 0.0
        self.gui.draw_proposal_msg = None
        self.gui.review_mode = False
        self.game_recorded = False
        self.ai_thinking = False
        self.ai_move_pending = None
        self.update_gui_stats()

    def save_game(self):
        """현재 게임 저장 (날짜+순서)"""
        try:
            if not os.path.exists("saves"):
                os.makedirs("saves")
            
            today = datetime.datetime.now().strftime("%Y%m%d")
            # 해당 날짜로 시작하는 파일들 확인
            files = [f for f in os.listdir("saves") if f.startswith(today) and f.endswith(".json")]
            
            # 다음 순번 결정
            next_seq = 1
            if files:
                sequences = []
                for f in files:
                    try:
                        # 형식: YYYYMMDD_seq.json
                        parts = f.split('_')
                        if len(parts) >= 2:
                            seq_part = parts[1].split('.')[0]
                            sequences.append(int(seq_part))
                    except (ValueError, IndexError):
                        continue
                if sequences:
                    next_seq = max(sequences) + 1
            
            filename = f"saves/{today}_{next_seq}.json"
            data = self.board.serialize()
            with open(filename, 'w') as f:
                json.dump(data, f)
            
            print(f"Game saved to {filename}")
            self.gui.draw_proposal_msg = f"저장되었습니다: {today}_{next_seq}"
            self.gui.draw_proposal_time = pygame.time.get_ticks()
        except Exception as e:
            print(f"Failed to save game: {e}")

    def load_game(self):
        """저장된 게임 불러오기 (파일 선택 다이얼로그)"""
        if not os.path.exists("saves"):
            self.gui.draw_proposal_msg = "저장된 게임이 없습니다."
            self.gui.draw_proposal_time = pygame.time.get_ticks()
            return
            
        try:
            # macOS osascript를 사용하여 파일 선택 다이얼로그 표시
            abspath = os.path.abspath("saves")
            script = f'POSIX path of (choose file with prompt "불러올 파일을 선택하세요:" default location (POSIX file "{abspath}"))'
            cmd = ['osascript', '-e', script]
            
            process = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
            stdout, stderr = process.communicate()
            
            if process.returncode != 0:
                # 사용자가 취소했을 경우
                return
                
            file_path = stdout.strip()
            if not file_path:
                return

            with open(file_path, 'r') as f:
                data = json.load(f)
                self.gui.review_game_data = data
                self.gui.review_mode = True
                self.gui.review_index = len(data['move_history'])
                self.update_review_board()
                
                fname = os.path.basename(file_path)
                self.gui.draw_proposal_msg = f"게임을 불러왔습니다: {fname}"
                self.gui.draw_proposal_time = pygame.time.get_ticks()
        except Exception as e:
            print(f"Failed to load game: {e}")

    def update_review_board(self):
        """복기 모드에서 현재 인덱스에 맞는 보드 상태 생성"""
        if not self.gui.review_game_data:
            return
            
        data = self.gui.review_game_data
        # 해당 시점까지의 수만 포함된 데이터 생성
        temp_data = {
            'initial_state': data['initial_state'],
            'move_history': data['move_history'][:self.gui.review_index],
            'winner': None,
            'is_draw': False
        }
        self.gui.review_board = JanggiBoard.deserialize(temp_data)

    
    async def handle_ai_turn(self):
        """AI 턴 처리"""
        if self.board.current_player == self.ai.player and not self.board.game_over:
            if not self.ai_thinking:
                # AI가 수를 계산하기 시작
                self.ai_thinking = True
                move = self.ai.get_best_move(self.board)
                if move:
                    from_pos, to_pos = move
                    piece = self.board.board[from_pos[0]][from_pos[1]]
                    if piece:
                        # 애니메이션 시작
                        self.gui.start_animation(piece, from_pos, to_pos)
                        self.ai_move_pending = move
                else:
                    self.ai_thinking = False
    
    async def update(self, dt: float):
        """게임 업데이트"""
        # 애니메이션 업데이트
        animation_active = self.gui.update_animation(dt)
        
        # 애니메이션이 완료되고 AI 이동이 대기 중이면 정리
        if not animation_active and self.ai_move_pending:
            # update_animation이 이미 이동을 수행했으므로 정리만 함
            self.ai_move_pending = None
            self.ai_thinking = False
        
        # AI 턴 처리 (애니메이션이 없을 때만, 게임이 종료되지 않았을 때만, 복기 모드가 아닐 때만)
        if not animation_active and not self.ai_thinking and not self.board.game_over and not self.gui.review_mode:
            await self.handle_ai_turn()

        # 정식 종료 시 기록 (복기 모드 아닐 때만)
        if not self.gui.review_mode and self.board.game_over and not self.game_recorded:
            if self.board.is_draw:
                self.record_game_result(False, is_draw=True)
            else:
                human_won = (self.board.winner == self.human_player)
                self.record_game_result(human_won)

    
    def handle_click(self, pos: Tuple[int, int]):
        """클릭 처리"""
        # SAVE 버튼 클릭
        if self.gui.save_button_rect.collidepoint(pos):
            self.save_game()
            return

        # LOAD 버튼 클릭
        if self.gui.load_button_rect.collidepoint(pos):
            self.load_game()
            return

        # 게임이 종료되었으면 클릭 확인
        if self.board.game_over:
            res = self.gui.handle_click(pos)
            if res == "RESTART":
                self.restart_game()
            elif res == "QUIT":
                pygame.event.post(pygame.event.Event(pygame.QUIT))
            return

        # 복기 모드 재생 컨트롤 클릭
        if self.gui.review_mode:
            if self.gui.play_start_rect.collidepoint(pos):
                self.gui.review_index = 0
                self.update_review_board()
            elif self.gui.play_prev_rect.collidepoint(pos):
                self.gui.review_index = max(0, self.gui.review_index - 1)
                self.update_review_board()
            elif self.gui.play_next_rect.collidepoint(pos):
                self.gui.review_index = min(len(self.gui.review_game_data['move_history']), self.gui.review_index + 1)
                self.update_review_board()
            elif self.gui.play_end_rect.collidepoint(pos):
                self.gui.review_index = len(self.gui.review_game_data['move_history'])
                self.update_review_board()
            elif self.gui.play_exit_rect.collidepoint(pos):
                self.gui.review_mode = False
                self.gui.review_board = None
                return
            
            # 복기 모드에서는 장기판 클릭 무시 (또는 복기 모드 종료 기능을 넣을 수도 있음)
            # 여기서는 빈 공간 클릭 시 복기 모드 종료? 일단 유지
            return

        # 무승부 제안 버튼 클릭 확인
        if self.gui.draw_button_rect.collidepoint(pos):
            # 사용자가 무승부 제안
            self.gui.draw_proposal_time = pygame.time.get_ticks()
            if self.ai.should_accept_draw(self.board):
                self.gui.draw_proposal_msg = "상대방이 무승부 제안을 수락했습니다."
                self.board.declare_draw()
            else:
                self.gui.draw_proposal_msg = "상대방이 무승부 제안을 거절했습니다."
            return

        # AI 턴이거나 애니메이션 중이면 클릭 무시
        if self.board.current_player == self.ai.player or (self.gui.animation and self.gui.animation.active):
            return
        
        # 사용자 클릭 처리
        if self.gui.handle_click(pos):
            # 이동이 완료되면 AI 턴으로 전환
            pass
    
    async def run(self):
        """게임 실행"""
        running = True
        clock = pygame.time.Clock()
        
        while running:
            dt = clock.tick(60) / 1000.0
            
            # 게임 업데이트
            await self.update(dt)
            
            # 이벤트 처리
            for event in pygame.event.get():
                if event.type == pygame.QUIT:
                    running = False
                elif event.type == pygame.KEYDOWN:
                    if self.gui.review_mode:
                        if event.key == pygame.K_LEFT:
                            self.gui.review_index = max(0, self.gui.review_index - 1)
                            self.update_review_board()
                        elif event.key == pygame.K_RIGHT:
                            self.gui.review_index = min(len(self.gui.review_game_data['move_history']), self.gui.review_index + 1)
                            self.update_review_board()
                        elif event.key == pygame.K_ESCAPE:
                            self.gui.review_mode = False
                            self.gui.review_board = None
                elif event.type == pygame.MOUSEMOTION:
                    # 마우스 이동 시 호버링 처리
                    self.gui.handle_mouse_motion(event.pos)
                elif event.type == pygame.MOUSEBUTTONDOWN:
                    if event.button == 1:  # 왼쪽 클릭
                        self.handle_click(event.pos)

            
            # 화면 그리기
            self.gui.draw()
            
            # 웹 브라우저 이벤트 루프를 위해 양보
            await asyncio.sleep(0)
        
        # 게임 도중 종료 시 패배 처리
        if not self.board.game_over and not self.game_recorded and len(self.board.move_history) > 1:
            self.record_game_result(False)

        pygame.quit()

async def main():
    game = JanggiGame()
    await game.run()

if __name__ == "__main__":
    asyncio.run(main())

