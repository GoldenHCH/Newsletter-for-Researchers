# Solved Elsewhere: short-form explainers

Two-character explainer videos in the style of the "Peter and Stewie explain X" reels, made for Afterword. Each one is the Bullseye "Solved elsewhere" post (channel 8 in `bullseye-2026-11-15.md`) turned into a 45 to 60 second video: a modern ML result, and the older paper from another field that got there first.

## Why this series

- The two-voice bicker format already works for paper explainers. The draw is the structure (one voice confused, one smug, fast captions, a busy background), and that doesn't depend on whose voices they are.
- "Solved elsewhere" is Afterword's pitch in miniature: the paper your work needs already exists, often in a field you'd never search.
- Original characters and original backgrounds mean the account can't be struck down, and the characters become Afterword's own.

## Audience and channels

Bullseye says to avoid the undergrad TikTok crowd. The format reaches them easily, so the topics have to be ones only ML people care about.

1. **X and YouTube Shorts first.** ML researchers and engineers are there. Use `?ref=x` and `?ref=yt`.
2. **LinkedIn** for the industry ML engineers in Bullseye's second audience. Use `?ref=li`.
3. **TikTok and Reels last**, and only if 1 and 2 bring sign-ups. Use `?ref=tt` and `?ref=ig`.

Success is sign-ups by ref code, not views.

## The characters

Both are index cards, in the DESIGN.md look: card stock, blue-black ink, one red rule. They have simple faces drawn in ink.

| | **Gramps** | **v1** |
|---|---|---|
| What it is | A yellowed 1960s journal paper from control theory, statistics, physics or OR | A fresh arXiv preprint with forty authors and a logo in the figure |
| Voice | Slow, dry, unimpressed. Says the year and the journal like a citation. | Fast and excited. Says "novel" and "just dropped." |
| Role | Knows the old paper and gets every punchline | Announces the "new" idea, then has to ask how anyone was supposed to find the old one |
| Look | Yellowed card, coffee ring, typewriter type | Crisp white card, sans-serif, a "v1" stamp in the corner |

Voices are designed from scratch in ElevenLabs (Voice Design), not cloned from anyone. Mark each video as AI-generated on every platform.

## Format rules

- **Length:** 45 to 60 seconds, about 130 to 150 spoken words.
- **Hook within 2 seconds:** v1 announces the new idea and Gramps comes back with the year.
- **Captions:** one or two words at a time, large, centered. Source Serif 4 for Gramps, system sans for v1.
- **Background:** no game footage. Use a pen writing the equation on a ruled card, or index cards being sorted, made in Remotion so we own it.
- **Accuracy:** every claim has to hold up against the paper. Researchers will screenshot a mistake. Put the full citations in the caption or a pinned comment.
- **End card (3 s):** "A research coworker that reads the literature, so you don't miss the paper your work needs." and `afterword.fyi`. Don't call it "free" anywhere.

## Pilot scripts

### 1. Diffusion models, 1982

**On screen:** Song et al. 2021 ← Anderson 1982

> **v1:** New paper just dropped. You generate images by adding noise, then learning to run the noise *backwards*.
> **Gramps:** Backwards. In time.
> **v1:** Reverse the diffusion. Totally novel.
> **Gramps:** Brian Anderson. 1982. *Stochastic Processes and their Applications.* "Reverse-time diffusion equation models."
> **v1:** That's a math journal.
> **Gramps:** He showed a diffusion run forward has a reverse-time twin. The only extra thing you need is the gradient of the log density.
> **v1:** ...The score?
> **Gramps:** The score.
> **v1:** So when Song and friends wrote score-based SDEs in 2021—
> **Gramps:** They cited me. Look it up.
> **v1:** Okay, but how was I supposed to find a 1982 math paper?
> **Gramps:** You weren't. That's what a coworker is for.

Sources: B. D. O. Anderson, "Reverse-time diffusion equation models," *Stochastic Processes and their Applications* 12(3), 1982. Y. Song et al., "Score-Based Generative Modeling through Stochastic Differential Equations," ICLR 2021.

### 2. State space models, 1960

**On screen:** S4 / Mamba ← Kalman 1960

> **v1:** New architecture just dropped. No attention. Just a hidden state: x-dot equals A x plus B u.
> **Gramps:** Say that again.
> **v1:** x-dot equals A x plus B u. y equals C x.
> **Gramps:** That's a state-space model. Control engineers have been writing it since Kalman, 1960.
> **v1:** But ours is *learned*. And *discretized*.
> **Gramps:** Discretizing a continuous system is a controls homework problem.
> **v1:** Okay, the S4 paper does say it's built on state spaces.
> **Gramps:** It's in the title.
> **v1:** I don't have time to read sixty years of control theory.
> **Gramps:** Then get a coworker who does.

Sources: R. E. Kalman, "A New Approach to Linear Filtering and Prediction Problems," *Journal of Basic Engineering* 82(1), 1960. A. Gu, K. Goel, C. Ré, "Efficiently Modeling Long Sequences with Structured State Spaces," ICLR 2022.

### 3. Momentum, 1964

**On screen:** SGD momentum ← Polyak 1964

> **v1:** Optimizer trick: keep a running velocity of your gradients so you roll right through the flat parts.
> **Gramps:** The heavy ball.
> **v1:** The what?
> **Gramps:** Boris Polyak, 1964. A heavy ball rolling down the loss surface. It keeps its momentum.
> **v1:** Every PyTorch optimizer has a momentum argument.
> **Gramps:** You're welcome.
> **v1:** What about Nesterov?
> **Gramps:** 1983. Also a Soviet journal. Also older than you.
> **v1:** Why does nobody tell us this stuff?
> **Gramps:** Somebody could. Every week.

Sources: B. T. Polyak, "Some methods of speeding up the convergence of iteration methods," *USSR Computational Mathematics and Mathematical Physics* 4(5), 1964. Y. Nesterov, "A method for solving the convex programming problem with convergence rate O(1/k²)," *Soviet Mathematics Doklady* 27, 1983.

## Backlog of topics

- Backpropagation ← the adjoint method in optimal control (Kelley 1960, Bryson 1961) and reverse-mode autodiff (Linnainmaa 1970)
- Attention as kernel smoothing ← Nadaraya 1964, Watson 1964
- Dropout and ensembles ← bagging (Breiman 1996)
- Contrastive learning ← noise-contrastive estimation (Gutmann and Hyvärinen 2010)
- RLHF reward models ← paired comparisons (Bradley and Terry 1952)

Check each one against the papers before scripting it.

## Production

1. Design both voices in ElevenLabs Voice Design and save them. This spends credits.
2. Generate each line as its own clip so the timing can be tuned.
3. Build the video in Remotion: the two card characters, word-by-word captions, the pen-on-card background and the end card. Render at 1080×1920.
4. Post with the citations in the caption, the AI label on, and the channel's ref link.
