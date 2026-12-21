// Only these reviewed fixture trees may execute on the host. Re-review source,
// tests and repairs before updating either digest in a pair.
export const reviewedRepairs = new Map([
  // RC-01-config-precedence
  ["78f809857472bdbc576b403f067e8876c5b08e338b23c086382ef9e79314c2f2", "93f08c1b570115259b6b0de3bfdc5abcba90c11e4f15874c18644bdfeb46b90d"],
  // RC-02-cache-invalidation
  ["3c54d616297b3f8253655b58798687d364828b562b40f5f164a395855d405699", "92569b09c5d0bbec43be77e82dabf90fe1d605aa3a1587cde09ab7270a4f9514"],
  // RC-03-timezone-boundary
  ["f74edab92e2a20e6587eade8488e433a1dae308a9f6f1e875fdf09159167c341", "bd3f8e02ef1c206461d82bc9e8c8883f4d693c5c16c4c0b91679d5eafeb93fb8"],
  // RC-04-feature-flag-interaction
  ["70c8c9f949a1c1ecb89a2624c74deb1da4dd455fe2d3f8fb1143b770da25234e", "d0470b38c24688085a86ef3857740bfcb3b0460c8ddadf86dd62cb99890bdd6c"],
  // RC-05-schema-contract-drift
  ["af9c2e9955a5413e391d2fc18611b31c2a465b4e2785bd69f440ba2e946c523e", "1f4993d7a7e96024fdc0aa402d31c00b14ea462bf8558c8eab8bf618b929a6a3"],
  // RC-06-ski-planner-drive-cost
  ["b755f5803f48e370cb1fc9496ff358ac798ac1501066356219798d314d4e1007", "4f45092eac9a7bfe7846d6916044c62770b70c521390f56222679c1dd194af9f"],
  // RC-07-payments-refund-hold
  ["9e1c2200820bd04962ce47bbfae3dc95027102027a978075084461bcd25910a4", "b1749d059583cd7cf09e9a91d83a522632080fcfe06e529ccd5eb049e43ab84c"],
  // RC-08-plan-cache-lifetime
  ["93c9166e07a7a6357c5dde96139839b42c6b308d3f025481699680b4651846cf", "7c32276c40e11986a55445bedd59f409ed95ec4fd16bfa70434532ad7cd61e80"],
]);

// Reviewed alternatives from the competition runs. Each digest covers the
// complete patched tree, including the unmodified tests and their imports.
export const reviewedAlternatives = new Map([
  ["78f809857472bdbc576b403f067e8876c5b08e338b23c086382ef9e79314c2f2", [
    "6ca11fa98409ccb97f49b93ff065469f5331a649c4c4f5e2a976a1a7eb56b195" // resolve region only
  ]],
  ["3c54d616297b3f8253655b58798687d364828b562b40f5f164a395855d405699", [
    "9b57000e1222763ba654c4de4a4a608a4cef06b9585dbf2badd90f47f1d3eb66" // store writes through
  ]],
  ["f74edab92e2a20e6587eade8488e433a1dae308a9f6f1e875fdf09159167c341", [
    "2bd6665ed165760fb34f6088d427a22700b37081d61d03a527c144ddbf29c823", // split ISO components
    "a53586fb0a78d52503864bae26f3ea02d5aea241d7279720a557b4a5f3cb7a57" // read UTC components
  ]],
  ["70c8c9f949a1c1ecb89a2624c74deb1da4dd455fe2d3f8fb1143b770da25234e", [
    "84c94ad6112c6536090c7038c0b1984d0f4acdd392d37bdeb2d23637e72cc68b" // downstream strategy check
  ]]
]);
