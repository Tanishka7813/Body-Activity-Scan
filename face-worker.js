// Runs the face model on its own thread, so that it does not hold up the skeleton.
import { FaceLandmarker, FilesetResolver } from "./node_modules/@mediapipe/tasks-vision/vision_bundle.mjs";

async function load() {
  const files = await FilesetResolver.forVisionTasks(new URL("./node_modules/@mediapipe/tasks-vision/wasm", import.meta.url).href, true);
  return FaceLandmarker.createFromOptions(files, {
    // On the processor, because on the graphics card it slowed the skeleton from 27 to 17 pictures a second.
    baseOptions: { modelAssetPath: new URL("./models/face_landmarker.task", import.meta.url).href, delegate: "CPU" },
    runningMode: "VIDEO",
    numFaces: 1,
    outputFaceBlendshapes: true,
    outputFacialTransformationMatrixes: true,
  });
}

const loading = load();
loading.then(() => postMessage({ ready: true }), (error) => postMessage({ problem: String(error?.message ?? error) }));

// The model follows a face from picture to picture. When the close-up moves, it would look in the old place and return a distorted
// face, so it first gets an empty picture. That makes it lose the face and search again.
const empty = new OffscreenCanvas(64, 64);
empty.getContext("2d").fillRect(0, 0, 64, 64);

onmessage = async ({ data: { picture, moved, ...job } }) => {
  const model = await loading;
  try {
    if (moved) model.detectForVideo(empty, performance.now());
    const { faceLandmarks: [landmarks], faceBlendshapes: [shapes], facialTransformationMatrixes: [matrix] } =
      model.detectForVideo(picture, performance.now());
    if (!landmarks || !shapes || !matrix) return postMessage({ ...job, face: null });
    const scores = Object.fromEntries(shapes.categories.map((c) => [c.categoryName, c.score]));
    postMessage({ ...job, picture, face: { landmarks, matrix: matrix.data, scores } }, [picture]); // the page reads the hair length and the tongue from it
  } catch (error) {
    console.error(error);
    postMessage({ ...job, face: null }); // the next picture gets another try
  } finally {
    picture.close(); // does nothing if it was sent back
  }
};
