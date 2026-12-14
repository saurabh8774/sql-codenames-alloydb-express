import axios from 'axios';

const http = axios.create({
  baseURL: '/api',
  timeout: 120000,
});

export const api = {
  getOverview: () => http.get('/overview').then((r) => r.data),
  createGame: (scenario_id = 'alloydb_express', role_mode = 'human_spymaster') =>
    http.post('/games', { scenario_id, role_mode }).then((r) => r.data),
  getGame: (gameId) => http.get(`/games/${gameId}`).then((r) => r.data),
  searchBoard: (gameId, payload) =>
    http.post(`/games/${gameId}/search`, payload).then((r) => r.data),
  runShowdown: (gameId, payload) =>
    http.post(`/games/${gameId}/showdown`, payload).then((r) => r.data),
  runAssassinRadar: (gameId, payload) =>
    http.post(`/games/${gameId}/assassin-radar`, payload).then((r) => r.data),
  executeTurn: (gameId, payload) =>
    http.post(`/games/${gameId}/execute-turn`, payload).then((r) => r.data),
  humanGuess: (gameId, position) =>
    http.post(`/games/${gameId}/guess`, { position }).then((r) => r.data),
  passTurn: (gameId) => http.post(`/games/${gameId}/pass`).then((r) => r.data),
  generateAiClue: (gameId) =>
    http.post(`/games/${gameId}/ai-clue`).then((r) => r.data),
  searchCorpus: (payload) =>
    http.post('/corpus/search', payload).then((r) => r.data),

  // 2-Player Versus APIs
  createVersusGame: (payload) =>
    http.post('/versus/games', payload).then((r) => r.data),
  versusSubmitClue: (gameId, payload) =>
    http.post(`/versus/${gameId}/clue`, payload).then((r) => r.data),
  versusGuess: (gameId, position) =>
    http.post(`/versus/${gameId}/guess`, { position }).then((r) => r.data),
  versusAiGuess: (gameId, engine) =>
    http.post(`/versus/${gameId}/ai-guess`, { engine }).then((r) => r.data),
  versusEndTurn: (gameId) =>
    http.post(`/versus/${gameId}/end-turn`).then((r) => r.data),
  versusPowerup: (gameId, payload) =>
    http.post(`/versus/${gameId}/powerup`, payload).then((r) => r.data),
  versusAiClue: (gameId) =>
    http.post(`/versus/${gameId}/ai-clue`).then((r) => r.data),
};
