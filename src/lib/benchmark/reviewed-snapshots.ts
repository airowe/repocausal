// Only these reviewed fixture trees may execute on the host. Re-review source,
// tests and repairs before updating either digest in a pair.
export const reviewedRepairs = new Map([
  // RC-01-config-precedence
  ["d1b1685abf258fbe15e6010f7231aa8a75060025d61b016e2290bb2cb497f90d", "a96128c3fc087740fb7659f1ee7308eb6f0e49db68c7a54865205314f82f2e00"],
  // RC-02-cache-invalidation
  ["8f8ee13c4cc62ee4986cdc920abe9a68cf66ed5025d49296b2d76f32aaf570b6", "83441a1dbde108aa69e74742e86097042f78630444079bb4427483ba10144286"],
  // RC-03-timezone-boundary
  ["479998e52059544fbbaf7a352418daaedbad288e5b38db3a9927134d9434630f", "78544e4d28441d1d2d6789e3ad6f707ae6e3bd994c47db894554a4f0d25ccad8"],
  // RC-04-feature-flag-interaction
  ["aeec31d5f6a548cc5a027aafd9064025683d4f08d5db8d96e40a1c5ba43b849f", "dc4b6df466c7b70b5ca119b515108d1c896c6ec74b4056e39866227c82a70a44"],
  // RC-05-schema-contract-drift
  ["ca56cf0a88734fb96b222860d2b96ec837775bb20ecd66da70fc412a01342e23", "5a621ca325b8be8cbcb0e6b69cc74989102a92445a3c800d5fc8dc08ed740799"],
  // RC-06-ski-planner-drive-cost
  ["b755f5803f48e370cb1fc9496ff358ac798ac1501066356219798d314d4e1007", "4f45092eac9a7bfe7846d6916044c62770b70c521390f56222679c1dd194af9f"],
  // RC-07-payments-refund-hold
  ["9e1c2200820bd04962ce47bbfae3dc95027102027a978075084461bcd25910a4", "b1749d059583cd7cf09e9a91d83a522632080fcfe06e529ccd5eb049e43ab84c"],
  // RC-08-plan-cache-lifetime
  ["93c9166e07a7a6357c5dde96139839b42c6b308d3f025481699680b4651846cf", "7c32276c40e11986a55445bedd59f409ed95ec4fd16bfa70434532ad7cd61e80"],
  // RC-09-missing-focused-input
  ["dc0d7c79ab47da8d644b3a08a515591d717fe32efaca0b48076347f65850f69c", "b7592dcb08a1942eb3f56964726e5152962ecb15a3439f15904991523dc21994"],
]);

// Reviewed alternatives from the competition runs. Each digest covers the
// complete patched tree, including the unmodified tests and their imports.
export const reviewedAlternatives = new Map([
  ["d1b1685abf258fbe15e6010f7231aa8a75060025d61b016e2290bb2cb497f90d", [
    "091607d3b106ca8443b06b7398fc605e33c0560cf370ae3d0663ea871aa68d00" // resolve region only
  ]],
  ["8f8ee13c4cc62ee4986cdc920abe9a68cf66ed5025d49296b2d76f32aaf570b6", [
    "7023c5503f2cf22e09cce5824ecbe6c9af5a8202ff6ea3a899d374c154f81802" // store writes through
  ]],
  ["479998e52059544fbbaf7a352418daaedbad288e5b38db3a9927134d9434630f", [
    "57c6857d7d946014a02eb7921b318e2dd6e2ba7146295f7b545e63d84000102f", // split ISO components
    "42a5735d8ce12a39157898c6327ee768ba19533f9acefd4bf701809c3046bb99" // read UTC components
  ]],
  ["aeec31d5f6a548cc5a027aafd9064025683d4f08d5db8d96e40a1c5ba43b849f", [
    "b18c6857ce7efa7832dcacab104446bddca0541bb8119a7594338c1780565138" // downstream strategy check
  ]]
]);
