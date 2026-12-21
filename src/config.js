// Scene constants (shared by the terrain, scene, map and player modules)
export const SEA_Y = -1.2;
export const ISLAND_R = 150;
export const SHORE_START = ISLAND_R - 45;
// beach: white sand along the whole waterline, plus one open beach area on the south-west coast
// (no trees, grass or flowers there; the rest of the coast becomes beach later)
export const BEACH_ANGLE = 1.2, BEACH_HALF = 0.5, BEACH_D = 92;
export const FLOOR = -6;
export const FLAT_H = 3.5;
export const CAMP = { x: 12, z: -10 };           // campsite (flattened clearing)
export const TENT = { x: CAMP.x - 5.5, z: CAMP.z - 2 };
export const GRAVITY = 22, JUMP_V = 7.6, EYE_STAND = 1.7, EYE_CROUCH = 0.85;
export const TREE_COUNT = 340, ROCK_COUNT = 110, LOG_COUNT = 22, GRASS_COUNT = 48000, GRASS_SCALE = 0.25;   // grass clumps; GRASS_SCALE sizes grass.glb
export const FLOWER_COUNT = 700, FOAM_COUNT = 420, BIRD_COUNT = 10, BUTTERFLY_COUNT = 14;
export const FIREFLY_COUNT = 90, SNOW_COUNT = 2500, RAIN = 14000, RX = 45, LEN = 0.9;

// bridge: two lanes (one each way, concrete median) with pedestrian sidewalks behind railings, from a flat plaza on the west shore out over the sea.
// the far end (X1) is closed: striped barrier, STOP sign per lane, ROAD CLOSED plate
export const BRIDGE = { X0: -102, X1: -158, HALF_W: 7.5, ROAD_HW: 4.5, DECK_Y: 3.0, PLAZA_X: -84, PLAZA_HX: 18, PLAZA_HZ: 20 };
