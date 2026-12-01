// Sprite rectangles use fractions of the original photo dimensions.
// photoSpanMm estimates the full photo width at the lesion plane using the depicted body part.
// At zoom 1, drawerWidth is the width of the intact collection item in CSS pixels.
export const STAGES = [
  {
    "id": 1,
    "photoSpanMm": 185,
    "name": "脛（すね）",
    "width": 1024,
    "height": 1536,
    "base": "./assets/01-base.webp",
    "sprite": "./assets/01-crust.webp",
    "thumb": "./assets/01-thumb.webp",
    "box": {
      "x": 0.44238281,
      "y": 0.49283854,
      "w": 0.10449219,
      "h": 0.05013021
    },
    "drawerWidth": 78,
    "stiffness": 0.85,
    "toughness": 1.15
  },
  {
    "id": 2,
    "photoSpanMm": 120,
    "name": "膝",
    "width": 414,
    "height": 414,
    "base": "./assets/02-base.webp",
    "sprite": "./assets/02-crust.webp",
    "thumb": "./assets/02-thumb.webp",
    "box": {
      "x": 0.46859903,
      "y": 0.45169082,
      "w": 0.13043478,
      "h": 0.10144928
    },
    "drawerWidth": 64,
    "stiffness": 1.02,
    "toughness": 1.1
  },
  {
    "id": 3,
    "photoSpanMm": 155,
    "name": "前腕",
    "width": 414,
    "height": 414,
    "base": "./assets/03-base.webp",
    "sprite": "./assets/03-crust.webp",
    "thumb": "./assets/03-thumb.webp",
    "box": {
      "x": 0.4178744,
      "y": 0.43961353,
      "w": 0.20289855,
      "h": 0.22222222
    },
    "drawerWidth": 91,
    "stiffness": 0.92,
    "toughness": 0.82
  },
  {
    "id": 4,
    "photoSpanMm": 95,
    "name": "手の甲",
    "width": 414,
    "height": 414,
    "base": "./assets/04-base.webp",
    "sprite": "./assets/04-crust.webp",
    "thumb": "./assets/04-thumb.webp",
    "box": {
      "x": 0.50724638,
      "y": 0.51690821,
      "w": 0.0821256,
      "h": 0.0821256
    },
    "drawerWidth": 42,
    "stiffness": 0.93,
    "toughness": 0.95
  },
  {
    "id": 5,
    "photoSpanMm": 155,
    "name": "外くるぶし",
    "width": 414,
    "height": 414,
    "base": "./assets/05-base.webp",
    "sprite": "./assets/05-crust.webp",
    "thumb": "./assets/05-thumb.webp",
    "box": {
      "x": 0.49758454,
      "y": 0.50966184,
      "w": 0.0942029,
      "h": 0.07487923
    },
    "drawerWidth": 36,
    "stiffness": 1.13,
    "toughness": 0.88
  },
  {
    "id": 6,
    "photoSpanMm": 105,
    "name": "肘",
    "width": 414,
    "height": 414,
    "base": "./assets/06-base.webp",
    "sprite": "./assets/06-crust.webp",
    "thumb": "./assets/06-thumb.webp",
    "box": {
      "x": 0.43236715,
      "y": 0.50724638,
      "w": 0.14009662,
      "h": 0.10628019
    },
    "drawerWidth": 66,
    "stiffness": 1.34,
    "toughness": 1.19
  },
  {
    "id": 7,
    "photoSpanMm": 165,
    "name": "太もも",
    "width": 414,
    "height": 414,
    "base": "./assets/07-base.webp",
    "sprite": "./assets/07-crust.webp",
    "thumb": "./assets/07-thumb.webp",
    "box": {
      "x": 0.4468599,
      "y": 0.44202899,
      "w": 0.17149758,
      "h": 0.10144928
    },
    "drawerWidth": 84,
    "stiffness": 1.05,
    "toughness": 1.18
  },
  {
    "id": 8,
    "photoSpanMm": 74,
    "name": "指の関節",
    "width": 414,
    "height": 414,
    "base": "./assets/08-base.webp",
    "sprite": "./assets/08-crust.webp",
    "thumb": "./assets/08-thumb.webp",
    "box": {
      "x": 0.42512077,
      "y": 0.46618357,
      "w": 0.18357488,
      "h": 0.07004831
    },
    "drawerWidth": 51,
    "stiffness": 0.74,
    "toughness": 0.7
  },
  {
    "id": 9,
    "photoSpanMm": 210,
    "name": "ふくらはぎ",
    "width": 414,
    "height": 414,
    "base": "./assets/09-base.webp",
    "sprite": "./assets/09-crust.webp",
    "thumb": "./assets/09-thumb.webp",
    "box": {
      "x": 0.5,
      "y": 0.38888889,
      "w": 0.07729469,
      "h": 0.10144928
    },
    "drawerWidth": 55,
    "stiffness": 0.84,
    "toughness": 0.89
  },
  {
    "id": 10,
    "photoSpanMm": 125,
    "name": "脛の外側",
    "width": 414,
    "height": 414,
    "base": "./assets/10-base.webp",
    "sprite": "./assets/10-crust.webp",
    "thumb": "./assets/10-thumb.webp",
    "box": {
      "x": 0.41304348,
      "y": 0.28743961,
      "w": 0.1352657,
      "h": 0.2826087
    },
    "drawerWidth": 89,
    "stiffness": 1.12,
    "toughness": 0.93
  }
].map(stage=>{
  const {x,y,w,h}=stage.box;
  // Normalized saved mesh UVs stay centered on the same spot on the photo.
  return {...stage,drawerWidth:stage.drawerWidth*2,box:{x:x-w/2,y:y-h/2,w:2*w,h:2*h}};
});

export const stages = STAGES;
export default STAGES;
