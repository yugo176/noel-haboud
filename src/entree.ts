import { Attente } from './attente/attente';

// La vitre d'abord, seule et légère ; puis tout le reste, pendant qu'on la regarde.
const wait = new Attente();
wait.report(0.05);
import('./main').then(
  ({ start }) => start(wait),
  (error) => {
    console.error(error);
    document.body.dataset.etape = 'panne';
    wait.leave();
  },
);
