// Synthetic, entirely local portfolio projects and editable scenario inputs.
export const examples={
  order:{name:"Order fulfillment",file:"order-workflow.json",description:"Decision table, gateway routing, caught dispatch failure and parallel fulfillment.",initial:"express",scenarios:{
    express:{name:"Expedited order",description:"Expedited input follows the first gateway branch. External calls use deterministic mock outputs.",input:{order_total:85,weight_kg:1.2,expedited:true},mocks:{express_dispatch:{output:{tracking_id:"DEMO-1001",accepted:true}},reserve:{output:{reserved:true}},notify:{output:{sent:true}}}},
    standard:{name:"Standard order",description:"Non-expedited input follows the default branch, simulating a human review.",input:{order_total:125,weight_kg:2,expedited:false},mocks:{manual_review:{output:{approved:true}},reserve:{output:{reserved:true}},notify:{output:{sent:true}}}},
    failure:{name:"Mock service failure",description:"The express service fails with DispatchUnavailable. The configured catch routes to human review.",input:{order_total:85,weight_kg:1.2,expedited:true},mocks:{express_dispatch:{fail:"DispatchUnavailable"},manual_review:{output:{approved:true}},reserve:{output:{reserved:true}},notify:{output:{sent:true}}}}
  }},
  credit:{name:"Credit application review",file:"credit-review-workflow.json",description:"Fictional eligibility assessment, review routing, identity mock and audit record. Not a lending policy.",initial:"review",scenarios:{
    review:{name:"Manual assessment",description:"A fictional applicant follows the review route; actual decision outputs remain visible in state.",input:{credit_score:610,income:38000,age:35},mocks:{verify_identity:{output:{verified:true}},manual_review:{output:{assessment:"reviewed"}},record_assessment:{output:{recorded:true}}}},
    routine:{name:"Routine assessment",description:"A higher synthetic score follows the routine path, not a real credit approval.",input:{credit_score:780,income:80000,age:40},mocks:{verify_identity:{output:{verified:true}},record_assessment:{output:{recorded:true}}}},
    identity_failure:{name:"Identity check unavailable",description:"A mock failure is caught and routed to a human assessment.",input:{credit_score:780,income:80000,age:40},mocks:{verify_identity:{fail:"IdentityUnavailable"},manual_review:{output:{assessment:"manual"}},record_assessment:{output:{recorded:true}}}}
  }},
  fraud:{name:"Transaction risk triage",file:"fraud-triage-workflow.json",description:"Synthetic risk rules and high-risk investigation routing with a mock audit trail.",initial:"high",scenarios:{
    high:{name:"High synthetic risk",description:"High fictional risk score routes to a simulated analyst.",input:{risk_score:92,amount:120},mocks:{investigate:{output:{case_id:"DEMO-F01",review:"required"}},record_review:{output:{stored:true}}}},
    routine:{name:"Routine transaction",description:"Low fictional score and amount route to routine audit logging.",input:{risk_score:15,amount:100},mocks:{record_routine:{output:{stored:true}}}},
    large:{name:"Large synthetic amount",description:"The second gateway branch triggers the mock investigation.",input:{risk_score:20,amount:12000},mocks:{investigate:{output:{case_id:"DEMO-F02"}},record_review:{output:{stored:true}}}}
  }},
  document:{name:"Document approval",file:"document-approval-workflow.json",description:"Parallel format and signature checks, human review, exception handling and simulated archive.",initial:"review",scenarios:{
    review:{name:"Review required",description:"Independent simulated checks merge; a human review precedes archive.",input:{requires_review:true,pages:4},mocks:{verify_format:{output:{valid:true}},verify_signature:{output:{valid:true}},review_document:{output:{approved:true}},publish_document:{output:{reference:"DEMO-D01"}}}},
    routine:{name:"Routine document",description:"No human review is needed for this fictional input.",input:{requires_review:false,pages:3},mocks:{verify_format:{output:{valid:true}},verify_signature:{output:{valid:true}},publish_document:{output:{reference:"DEMO-D02"}}}},
    archive_failure:{name:"Mock archive failure",description:"A caught mock failure leads to an instantaneous wait and exception record (not a real retry).",input:{requires_review:false,pages:3},mocks:{verify_format:{output:{valid:true}},verify_signature:{output:{valid:true}},publish_document:{fail:"ArchiveUnavailable"},record_exception:{output:{recorded:true}}}}
  }}
};
