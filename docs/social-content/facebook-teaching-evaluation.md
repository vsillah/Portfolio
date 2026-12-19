# Facebook teaching evaluation

An authenticated admin can inspect a single teaching source they approved in Open Brain. Use the existing topic backlog endpoint with exactly these two parameters.

```text
GET /api/admin/social-content/topic-backlog?facebook_teaching_evaluation=1&receipt_id=<current-coverage-receipt>
```

The server checks the current owner pin, public summary, source and artifact hashes, approval, projection freshness and seven-day observation window. It looks for prior use of that receipt in calendar, queue and work records regardless of status, including cancelled attempts. It checks the pin again before returning the brief. These reads cannot reserve a slot or guarantee future uniqueness.

| Response | Meaning |
| --- | --- |
| 200 | The Unscored brief contains the approved summary, version references and research questions. |
| 400 | Supply one valid receipt ID and one evaluation flag. |
| 409 | No brief. Recheck source approval, ownership, uniqueness, freshness and prior use. |

The brief provides no measured performance evidence. It cannot create a draft, run a model, satisfy any review, approve a claim, schedule or publish. Keep raw Insights data, private audience information and provider responses out of this route.

The existing scored workflow still requires qualifying Facebook performance and public evidence, approved visuals, five independent reviews of the saved version, Human QA and a separate publication decision. The evaluation endpoint makes no changes to that workflow.
