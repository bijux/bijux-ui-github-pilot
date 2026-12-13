# Bijux UI GitHub pilot

This repository contains a frozen source replica of the public [Bijux documentation hub](https://github.com/bijux/bijux.github.io). It is being prepared as a non-production consumer of Bijux UI; the replicated files are not yet a deployed or qualified website.

The source lock records the upstream commit, documentation standards revision and content identities for the complete `docs/` tree and both MkDocs configuration files. The original configuration is retained as migration data and is not executed by the pilot. The upstream documentation includes legacy scripts and templates as source data; they are not approved for publication or execution by the new UI.

Run `node tooling/verify-source.ts` with Node 24 to check the replica against its lock. Run `node tooling/verify-upstream.ts` to fetch the recorded public upstream commit into a new `artifacts/upstream-hub` directory and compare the lock with its Git tree and documentation standards pin. The latter requires network access and refuses to overwrite an existing checkout. Run `node --test tests/verify-source.test.ts` for the verifier's negative cases. These checks establish source fidelity, not safe site output or upstream signature verification.

To prepare a deliberate source refresh, fetch the desired public hub revision into a separate Git checkout, then run `node tooling/prepare-source-refresh.ts <checkout> <full-commit-sha>`. The command leaves the active replica untouched and writes a verified candidate and `refresh-report.json` under `artifacts/source-refresh/<commit>/`. Review additions, removals, configuration changes and the documentation standards pin before adopting the candidate in a pull request; a prepared candidate is not an automatic update or a qualification of its content. Existing output is never overwritten. Run `node --test tests/prepare-source-refresh.test.ts` to exercise the refresh and change report.

The earlier synthetic consumer and reference experiments remain available in Git history. No production hub, domain, DNS or deployment is changed by this repository.
