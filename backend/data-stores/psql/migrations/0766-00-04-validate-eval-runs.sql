ALTER TABLE eval_runs VALIDATE CONSTRAINT fk_eval_runs__set;
ALTER TABLE eval_runs VALIDATE CONSTRAINT fk_eval_runs__community;
ALTER TABLE eval_runs VALIDATE CONSTRAINT fk_eval_runs__requester;
ALTER TABLE eval_runs VALIDATE CONSTRAINT fk_eval_runs__judge_prompt;
ALTER TABLE eval_run_arms VALIDATE CONSTRAINT fk_eval_run_arms__prompt;
ALTER TABLE eval_attempts VALIDATE CONSTRAINT fk_eval_attempts__case;
ALTER TABLE eval_runs VALIDATE CONSTRAINT fk_eval_runs__currency;
ALTER TABLE eval_attempts VALIDATE CONSTRAINT fk_eval_attempts__currency;
