// Behaviour tunables, all in one place.
(function (root) {
  'use strict';

  root.LuluConfig = Object.freeze({
    // Standing still between actions.
    holdSeconds: [3, 8],
    // Share of holds long enough for it in which she breathes (the stand_idle
    // clip: chest moving, an ear twitch, a swish of her tail) instead of
    // standing frozen.
    idleClipChance: 0.7,
    // Picked up (dragging her): how fast the lift plays, how fast whatever is
    // left of it plays once you let go, and how fast she is put down.
    pickupRate: 1.4,
    letGoRate: 2.5,
    putDownRate: 1.3,
    // Weighted random action after a hold. Never the same non-walk action twice.
    // "look" (turning to look at you) is the most common thing she does
    // besides walking.
    weights: Object.freeze({ walk: 32, look: 30, sniff: 12, sit: 10, stretch: 8, nap: 8 }),

    // Tricks (extra clips). Each is used only if its clip is in the manifest.
    // trickWeights join the random actions above; the shares below are how
    // often a trick replaces the usual reaction.
    trickWeights: Object.freeze({
      head_tilt: 6, play: 6, roll_over: 3, paw: 3, beg: 2, yawn: 3, scratch: 3, dig: 3,
    }),
    // Zoomies (the run clips): a dash at full gallop, now and then, when there
    // is room for it (or another screen to run onto). runLoops: gallop strides
    // before slowing down, unless she is heading for another screen.
    zoomiesWeight: 3,
    runLoops: [2, 5],
    // Her real gallop (about 900 px/s at Large) needs more room than most
    // screens have, so above runFullSpeedBelow clip px per frame only
    // runSpeedShare of the extra speed carries her forward. Below that (breaking
    // into the run, slowing down) her paws stay exactly planted; at full
    // gallop her legs are a blur and she is mostly off the ground.
    runFullSpeedBelow: 12,
    runSpeedShare: 0.5,
    yawnBeforeNap: 0.5, // yawn before lying down (sometimes)
    // Now and then she sits and gazes at you for a while (the gaze clips, cut
    // from sit) instead of the quick look.
    gazeWeight: 8,
    gazeSeconds: [8, 30],
    // When you click her or give her a command mid-action, the clip she is
    // playing speeds up to this rate until she is back on her feet, and she
    // answers from there (clips' exitFrames). Gentler for stopping a walk or
    // a run (her feet must not skid) and for waking up and lying down.
    hurryRates: Object.freeze({ default: 1.8, walk_stop: 1.4, run_stop: 1.4, wake_up: 1.5, lie_down: 1.5, turn: 2 }),
    // Coming because you asked (called, a treat, her ball): she walks this
    // much faster than her stroll, or runs if that gets her there in less than
    // runIfFaster of the time (only from far away: a run needs a long way to
    // speed up and slow down).
    briskWalkRate: 1.25,
    runIfFaster: 0.95,
    // "Come here": her stride may stretch or shorten this much so she stops at
    // the mouse. Called again within comeSamePx (at Large) of where she is
    // already heading, she just carries on.
    comeStrideRange: [0.82, 1.18],
    comeSamePx: 60,
    headTiltShare: 0.4, // noticing you: head tilt instead of a look
    rollOverShare: 0.35, // petting: roll over for a belly rub instead of a wag
    pawShare: 0.3, // clicking her: offer a paw instead of a wag
    spinBeforeNap: 0.7, // turn a circle before lying down
    begForTreats: true, // beg first when you give her a treat

    // Moods through the day. weights multiply the action weights above; hold
    // and nap multiply how long she stands still and how long she naps.
    moods: Object.freeze([
      Object.freeze({ name: 'morning', from: 6, to: 11, weights: { walk: 1.3, stretch: 1.6, nap: 0.3, zoomies: 2, yawn: 0.5 }, hold: 0.8, nap: 0.8 }),
      Object.freeze({ name: 'day', from: 11, to: 18, weights: {}, hold: 1, nap: 1 }),
      Object.freeze({ name: 'evening', from: 18, to: 22, weights: { walk: 0.7, sit: 1.3, gaze: 1.3, nap: 2.5, yawn: 2, zoomies: 0.6 }, hold: 1.3, nap: 1.5 }),
      Object.freeze({ name: 'night', from: 22, to: 6, weights: { walk: 0.4, look: 0.6, sniff: 0.5, nap: 6, yawn: 3, zoomies: 0.15, dig: 0.4 }, hold: 1.5, nap: 3 }),
    ]),

    // What she remembers about you (habits, from main): a trick you always ask
    // for gains this much weight, and at full fondness she looks at you this
    // many times as often. Away for hours, you get a longer welcome.
    favouriteTrickWeight: 12,
    fondLookFactor: 1.5,
    bigWelcomeMs: 4 * 60 * 60 * 1000,

    // The Energy setting: at full "playful" these actions happen this many
    // times as often (and as rarely at full "calm"); restful ones the other way
    // round. Likewise how long she stands still between actions.
    energyActive: Object.freeze(['walk', 'zoomies', 'toy', 'play', 'dig', 'roll_over', 'paw', 'beg']),
    energyRestful: Object.freeze(['nap', 'sit', 'gaze', 'yawn']),
    energyFactor: 2.5,
    energyHoldFactor: 2,

    // She notices the mouse coming near (within this many window pixels of
    // her nose or tail, at Large) and looks up at you, at most once per cooldown.
    noticeRadiusPx: 200,
    noticeCooldownMs: 30 * 1000,

    // Follow me: she walks when the mouse is more than this far from her
    // (window pixels at Large), and looks up once the mouse has been still
    // this long.
    followSlackPx: 200,
    followLookAfterMs: 2500,

    // Treats: in the sniff clip her nose touches the ground 223 clip pixels in
    // front of her centre (measured from sniff.webm around 2–2.5 s), and the
    // bone is "eaten" between these clip times (s).
    treatNoseReach: 223,

    // Water bowl: she gets thirsty after walking this far (clip pixels, about
    // 15 walk cycles), and sometimes just fancies a drink (weight below). To
    // land exactly at the bowl she may stretch or shorten her stride within
    // strideRange for that walk. The bowl stays this far from screen edges.
    thirstClipPx: 5000,
    drinkWeight: 5,
    strideRange: [0.88, 1.12],
    bowlEdgePx: 40,
    treatEatFrom: 1.6,

    // Dog bed: she naps in it when it is out. Her body is lined up over it
    // exactly (same stride stretching as the bowl). bedPadPx: clip pixels of
    // bed either side of her lying body.
    bedPadPx: 26,
    bedEdgePx: 20,

    // Squeaky toy (a ball). In the play clip her nose reaches the floor about
    // 141 clip pixels in front of her centre (frames 66-70), so she stops with
    // the ball centre toyNoseReach in front of her. On toyNudgeFrames she
    // nudges it: [frame, push in clip px/s].
    toyWeight: 5,
    toyNoseReach: 150,
    toyNudgeFrames: Object.freeze([Object.freeze([45, 25]), Object.freeze([69, 170])]),

    // Snow: 'auto' means December only. Flakes per 100 px of screen width.
    snowMonths: Object.freeze([11]), // 0-based: December
    snowFlakesPer100Px: 4,
    snowCheckMs: 10 * 60 * 1000, // how often 'auto' checks the date
    treatEatTo: 2.7,
    // Walk cycles per walk. Her real stride is long (about 322 px per cycle
    // at Large), so a few cycles already cover a good stretch of screen.
    walkLoops: [1, 3],
    napSeconds: [30, 120],
    // Share of walks that head off to the next screen (when there is one).
    tripChance: 0.25,
    // After 10 minutes of the user being away, the breathing loop stops and
    // she holds the still sleeping pose, so the animation uses no CPU.
    deepSleepAfterMs: 10 * 60 * 1000,

    // Mouse.
    alphaThreshold: 40, // a pixel counts as Lulu above this alpha
    hitRadiusPx: 4, // also count pixels this close to the cursor, so she is easy to grab
    hitCheckMs: 50, // at most one hit-test this often
    dragThresholdPx: 5,
    throwSampleMs: 90, // a throw takes its speed from the last this-many ms of the drag

    // Keep her this far (window pixels) from the screen edges.
    edgeMarginPx: 12,

    // Turning around: she narrows to this share of her width, flips, and
    // widens again, with a small hop (clip pixels).
    // The turn clip (turn.webm) plays this much faster than it was made.
    turnClipRate: 1.25,

    // Her lying-down artwork (lie_down, sleep_loop, wake_up and the sleeping
    // pose) is drawn about 15% bigger than her standing artwork, so she would
    // grow as she lies down and shrink as she gets up. While she is down she
    // is shown at lyingSize instead, easing in and out over these clip frames
    // (anchored at her feet). The clip files themselves are untouched.
    lyingSize: 1 / 1.15,
    lyingSizeRamps: Object.freeze({ lie_down: Object.freeze([30, 60]), wake_up: Object.freeze([70, 94]) }),
    // Without a turn clip she uses a quick squash-and-flip instead:
    turnMs: 420,
    turnMinSquash: 0.08,
    turnLiftPx: 7,

    // Petting: rub the mouse back and forth over her. A rub is this many
    // changes of direction, each after at least minTravel px, within windowMs.
    petMinTravelPx: 10,
    petReversals: 3,
    petWindowMs: 1500,
    petCooldownMs: 6000, // at most one wag per this long while you keep petting
    petNapExtendMs: 30 * 1000, // petting a napping Lulu lets her sleep at least this much longer

    // Tune mode (npm run tune).
    tuneHoldSeconds: [1, 2],
    tuneWeights: Object.freeze({ walk: 1 }),
    walkPaceRange: [0.7, 1.3],
  });
})(self);
