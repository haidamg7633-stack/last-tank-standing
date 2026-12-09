import './style.css';
import { GameEngine } from './core/GameEngine';

const appContainer = document.getElementById('app');
if (!appContainer) {
  throw new Error('Root #app container not found.');
}

const engine = new GameEngine(appContainer);
void engine.start();
