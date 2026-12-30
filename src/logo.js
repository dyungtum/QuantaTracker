// The logo's shapes, for the pictures drawn by hand: 3D replays, saved videos and the camera setup.
// Pages use assets/logo.svg and logo-on-dark.svg. A new logo changes those, assets/mark.svg and this file.
export const logo = {
  x: 66, y: 52, width: 1382, height: 754,
  brand: 'M440 57H805C893 57 957 123 957 196C957 216 952 236 943 254L800 546L713 418L768 305C772 296 777 284 777 268C777 231 749 203 713 203H455C423 203 367 232 338 281C305 326 258 431 258 468C258 520 292 551 337 551H511L598 687C580 702 559 710 535 710H255C150 710 72 623 72 508C72 404 150 258 245 146C315 88 362 57 440 57Z',
  ink: 'M437 380H638L917 799H721ZM946 255H1442L1393 387H1188L1051 800H969L907 705L1013 390H878Z',
};
// Draws it on a canvas, `height` tall, with its top left corner at x, y.
export function drawLogo(ctx, x, y, height, brand, ink) {
  const scale = height / logo.height;
  ctx.save();
  ctx.translate(x, y); ctx.scale(scale, scale); ctx.translate(-logo.x, -logo.y);
  ctx.fillStyle = brand; ctx.fill(new Path2D(logo.brand));
  ctx.fillStyle = ink; ctx.fill(new Path2D(logo.ink));
  ctx.restore();
}
