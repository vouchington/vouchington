ALTER TABLE eval_sets VALIDATE CONSTRAINT fk_eval_sets__classifier;
ALTER TABLE eval_sets VALIDATE CONSTRAINT fk_eval_sets__community;
ALTER TABLE eval_sets VALIDATE CONSTRAINT fk_eval_sets__creator;
ALTER TABLE eval_cases VALIDATE CONSTRAINT fk_eval_cases__post;
ALTER TABLE eval_cases VALIDATE CONSTRAINT fk_eval_cases__item;
ALTER TABLE eval_cases VALIDATE CONSTRAINT fk_eval_cases__added_by;
