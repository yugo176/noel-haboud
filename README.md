# Sous la glace

> Au milieu d'un lac gelé, un sapin est éteint. Mais sous la glace, son reflet brille déjà.
> C'est à vous de faire remonter Noël.

**À voir ici, avec le son : [noel-haboud.vercel.app](https://noel-haboud.vercel.app)**

![Le sapin enneigé, allumé au milieu du lac gelé. Son reflet brille dans la glace.](docs/neige.jpg)

## À essayer

1. **Allumer le sapin.** Gardez le doigt (ou le clic) appuyé sur la glace, puis relâchez. Après une seconde de silence, la lumière grimpe de branche en branche, et l'étoile s'allume à la fin de la première phrase de la musique.
2. **Décorer.** Touchez une branche : une boule sort du lac et s'y accroche, la branche ploie et sa neige tombe. Après trois boules, on peut offrir son sapin : le lien emporte les boules, et la personne qui le reçoit trouve le sapin éteint, à allumer elle-même.
3. **Faire un vœu.** Il coule dans le lac et devient une lueur, visible par tous.
4. **Passer de l'autre côté.** Le monde bascule : le reflet devient le vrai sapin, sans neige, sous une aurore boréale. Chaque vœu y est une étoile. Attendez quelques secondes : une étoile filante passe.

On peut tourner autour du sapin et zoomer à tout moment, à la souris, au doigt ou au clavier.

![De l'autre côté : le sapin sans neige, sous une aurore boréale et une étoile filante.](docs/autre-cote.jpg)

## Comment c'est fait

- **Le sapin** part d'un vrai modèle 3D, dont les branches sont réassemblées autour d'un seul tronc par `tools/tree/build.mjs` : 116 502 aiguilles, une neige épaisse posée sur chaque branche, 355 ampoules et 82 boules.
- **L'image** fonctionne comme une photo en pose longue : dès que la vue s'arrête, elle s'affine. Pendant un mouvement, elle réutilise l'image précédente.
- **La lumière** froide de la lune et celle, chaude, des ampoules sont calculées à part. L'allumage se joue donc sans redessiner le sapin.
- **La fluidité** est surveillée en continu : la page mesure la machine au chargement, puis adapte la qualité pour garder un mouvement régulier.
- **La musique et la lumière** partagent la même horloge, pour que l'étoile s'allume sur la bonne note.
- **Le chargement** est une vitre givrée. Un doigt y écrit « Noël » au rythme du téléchargement, puis le givre fond sur le lac. Le givre vient d'une simulation de cristaux de glace.
- **Les vœux** passent par un filtre qui refuse insultes, liens et numéros. Si la base ne répond plus, le reste de la page continue de marcher.

**Outils :** Three.js, WebGL2 et GLSL, TypeScript, Vite, Web Audio, Neon Postgres, Vercel. Aucun framework d'interface.

## Lancer le projet

```bash
npm install
npm run dev
```

En développement, les vœux sont gardés en mémoire : aucune base n'est nécessaire.

| Commande | Rôle |
|---|---|
| `npm run build` | vérifie les types et construit la page |
| `npm test` | teste le filtre, les vœux et les liens offerts |

En ligne, deux variables servent aux vœux : `DATABASE_URL`, l'adresse de la base Neon, et `VOEUX_CLE`, facultative, pour pouvoir masquer un vœu.

## Où trouver quoi

| Dossier | Contenu |
|---|---|
| `src/render` | la chaîne de rendu et les niveaux de qualité |
| `src/tree` | aiguilles, neige, boules, ampoules, poudre qui tombe |
| `src/scene` | lac, forêt, flocons, lueurs, aurore, étoile filante |
| `src/story` | la fissure, l'allumage, le passage de l'autre côté |
| `src/attente` | la vitre givrée du chargement |
| `src/audio`, `src/ui`, `src/wishes` | le son, les mots et les gestes, les vœux |
| `api`, `lib` | le carnet de vœux, côté serveur |

## Merci à

- **Sapin :** [Fir Sapling Medium](https://polyhaven.com/a/fir_sapling_medium), de Poly Haven (CC0)
- **Musique :** [We Wish You a Merry Christmas](https://pixabay.com/music/christmas-we-wish-you-a-merry-christmas-196020/), d'Abydos_Music (licence Pixabay)
- **Sons :** [LaSonothèque](https://lasonotheque.org), de Joseph Sardin (CC0)
- **Polices :** [Basteleur](https://velvetyne.fr/fonts/basteleur/), de Keussel, et [Bricolage Grotesque](https://github.com/ateliertriay/bricolage) (OFL)

Le détail des licences est dans [`public/licences.txt`](public/licences.txt).
