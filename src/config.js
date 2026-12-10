// Everything a non-developer may want to change lives here.
export const CONFIG = {
  // "Tap for location" opens this in a new tab. Swap for an exact pin
  // (e.g. a https://maps.app.goo.gl/… share link) whenever you have one.
  mapsUrl:
    'https://www.google.com/maps/search/?api=1&query=Mini+Turf+Club+Mahalaxmi+Racecourse+Mumbai',

  // Background music (file lives in /public/audio). Loops with a short crossfade.
  musicUrl: 'audio/music.mp3',
  musicVolume: 0.7,
  musicFadeIn: 2, // seconds
  loopCrossfade: 0.6, // seconds

  // Petals
  petalsMobile: 28,
  petalsDesktop: 45,

  // Scratch card: fraction cleared before the rest of the foil dissolves
  scratchThreshold: 0.5,
  scratchBrush: 26, // css px radius
};
