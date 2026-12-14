from datetime import datetime
from io import BytesIO
import json
import unittest
from unittest.mock import Mock, patch
from zipfile import ZipFile

import digest


def archive(filename, contents):
    stream = BytesIO()
    with ZipFile(stream, "w") as writer:
        writer.writestr(filename, contents)
    return ZipFile(stream)


def artifact(artifact_id, created_at, expired=False):
    return {
        "id": artifact_id,
        "created_at": created_at,
        "expired": expired,
        "workflow_run": {"id": artifact_id + 100},
    }


class DigestTest(unittest.TestCase):
    def test_pagination_excludes_current_day_and_stops_at_start(self):
        github = Mock()
        github.artifacts.side_effect = [
            [artifact(4, "2026-12-11T00:00:00Z"), artifact(3, "2026-12-10T10:00:00Z")],
            [artifact(2, "2026-12-10T00:00:00Z"), artifact(1, "2026-12-09T23:59:59Z")],
        ]
        with patch.object(digest, "PAGE_SIZE", 2):
            selected = digest.report_artifacts(
                github,
                datetime.fromisoformat("2026-12-10T00:00:00Z"),
                datetime.fromisoformat("2026-12-11T00:00:00Z"),
            )
        self.assertEqual([report["id"] for report in selected], [3, 2])
        self.assertEqual(github.artifacts.call_count, 2)

    def test_report_after_six_full_pages(self):
        github = Mock()
        start = datetime.fromisoformat("2026-12-12T00:00:00Z")
        end = start + digest.DAY
        with patch.object(digest, "PAGE_SIZE", 1):
            github.artifacts.side_effect = [
                *([artifact(i, end.isoformat())] for i in range(8, 2, -1)),
                [artifact(2, start.isoformat())],
                [artifact(1, "2026-12-11T23:59:59Z")],
            ]
            selected = digest.report_artifacts(github, start, end)
        self.assertEqual([report["id"] for report in selected], [2])

    def test_page_limit_rejects_partial_results(self):
        github = Mock()
        start = datetime.fromisoformat("2026-12-12T00:00:00Z")
        github.artifacts.return_value = [artifact(1, start.isoformat())]
        with patch.object(digest, "PAGE_SIZE", 1), patch.object(digest, "MAX_PAGES", 1):
            with self.assertRaisesRegex(ValueError, "page limit before the date boundary"):
                digest.report_artifacts(github, start, start + digest.DAY)

    def test_carry_forward_prunes_and_catches_up(self):
        previous = b"\n".join([
            b'{"start":"2026-10-29T00:00:00+00:00","end":"2026-12-09T00:00:00+00:00"}',
            b'{"createdAt":"2026-10-29T17:00:00Z","artifactId":1}',
            b'{"createdAt":"2026-12-08T15:00:00Z","artifactId":2}',
        ])
        github = Mock(remaining=1000)
        github.artifacts.return_value = [artifact(3, "2026-12-09T02:00:00Z")]
        github.download.return_value = archive(
            "test-plan-report.json", '{"run":{"id":"103"}}'
        )
        with archive("test-plan-digest.jsonl", previous) as bundled, BytesIO() as result:
            digest.collect(github, bundled, datetime.fromisoformat("2026-12-11T00:00:00Z"), result)
            header, carried, added = map(json.loads, result.getvalue().splitlines())
        self.assertEqual(header, {
            "start": "2026-10-30T00:00:00+00:00",
            "end": "2026-12-11T00:00:00+00:00",
        })
        self.assertEqual([carried["artifactId"], added["artifactId"]], [2, 3])

    def test_byte_window_drops_whole_oldest_timestamp_when_combining(self):
        previous = b"\n".join([
            b'{"start":"2026-12-08T00:00:00Z","end":"2026-12-09T00:00:00Z"}',
            b'{"createdAt":"2026-12-08T15:00:00Z","artifactId":3}',
            b'{"createdAt":"2026-12-08T12:00:00Z","artifactId":1}',
            b'{"createdAt":"2026-12-08T12:00:00Z","artifactId":2}',
        ])
        github = Mock(remaining=1000)
        github.artifacts.return_value = [artifact(4, "2026-12-09T02:00:00Z")]
        github.download.return_value = archive(
            "test-plan-report.json", '{"run":{"id":"104"}}'
        )
        # Three individual reports fit, but keeping just one of the tied pair
        # would incorrectly claim complete coverage from noon.
        with archive("test-plan-digest.jsonl", previous) as bundled, BytesIO() as result:
            with patch.object(digest, "REPORT_WINDOW_BYTES", 200):
                digest.collect(github, bundled, datetime.fromisoformat("2026-12-10T00:00:00Z"), result)
            header, *records = map(json.loads, result.getvalue().splitlines())
        self.assertEqual(header["start"], "2026-12-08T15:00:00+00:00")
        self.assertEqual(header["end"], "2026-12-10T00:00:00+00:00")
        self.assertEqual([record["artifactId"] for record in records], [3, 4])

    def test_window_can_roll_past_new_downloads_in_one_collection(self):
        github = Mock(remaining=1000)
        github.artifacts.return_value = [
            artifact(2, "2026-12-09T02:00:00Z"),
            artifact(1, "2026-12-09T01:00:00Z"),
        ]
        github.download.side_effect = lambda number, limit: archive(
            "test-plan-report.json", json.dumps({"run": {"id": str(number + 100)}})
        )
        with patch.object(digest, "REPORT_WINDOW_BYTES", 100), BytesIO() as result:
            digest.collect(github, None, datetime.fromisoformat("2026-12-10T00:00:00Z"), result)
            header, newest = map(json.loads, result.getvalue().splitlines())
        self.assertEqual(header["start"], "2026-12-09T02:00:00+00:00")
        self.assertEqual(newest["artifactId"], 2)

    @patch("digest.urlopen")
    def test_quota_boundary_resumes_inside_a_timestamp(self, urlopen):
        start = datetime.fromisoformat("2026-12-12T00:00:00Z")
        end = start + 6 * digest.DAY
        tied = "2026-12-12T12:00:00Z"
        github = digest.GitHub("owner/repo", "token", "https://api.github.com")
        response = urlopen.return_value.__enter__.return_value
        response.headers = {"X-RateLimit-Remaining": str(digest.REQUEST_RESERVE + 2)}
        response.read.return_value = json.dumps({"artifacts": [
            artifact(3, tied), artifact(2, tied), artifact(1, start.isoformat())
        ]}).encode()
        github.download = Mock(side_effect=lambda number, limit: archive(
            "test-plan-report.json", json.dumps({"run": {"id": str(number + 100)}})
        ))
        initial = json.dumps({"start": start.isoformat(), "end": start.isoformat()})
        with archive("test-plan-digest.jsonl", initial) as previous, BytesIO() as first:
            digest.collect(github, previous, end, first)
            checkpoint = first.getvalue()
        header, oldest, partial = map(json.loads, checkpoint.splitlines())
        self.assertEqual(datetime.fromisoformat(header["end"]), datetime.fromisoformat(tied))
        self.assertEqual([oldest["artifactId"], partial["artifactId"]], [1, 2])

        response.headers["X-RateLimit-Remaining"] = str(digest.REQUEST_RESERVE + 1)
        with archive("test-plan-digest.jsonl", checkpoint) as previous, BytesIO() as second:
            next_day = end + digest.DAY
            digest.collect(github, previous, next_day.replace(hour=2), second)
            header, *records = map(json.loads, second.getvalue().splitlines())
        self.assertEqual(header, {"start": start.isoformat(), "end": next_day.isoformat()})
        self.assertEqual([record["artifactId"] for record in records], [1, 2, 3])
        self.assertCountEqual([call.args[0] for call in github.download.call_args_list], [1, 2, 3])

    def test_old_complete_boundary_recovers_retained_reports(self):
        previous = '{"start":"2026-12-03T00:00:00Z","end":"2026-12-04T00:00:00Z"}'
        github = Mock(remaining=1000)
        github.artifacts.return_value = [
            artifact(2, "2026-12-07T12:00:00Z"),
            artifact(1, "2026-12-03T23:59:59Z", expired=True),
        ]
        github.listing.side_effect = [
            {"total_count": 2, "workflow_runs": [
                {"id": 102, "created_at": "2026-12-07T11:59:00Z",
                 "updated_at": "2026-12-07T12:30:00Z", "run_attempt": 1},
                {"id": 101, "created_at": "2026-12-05T11:59:00Z",
                 "updated_at": "2026-12-05T12:30:00Z", "run_attempt": 1},
            ]},
            {"total_count": 1, "jobs": [{"name": "plan", "conclusion": "skipped"}]},
        ]
        github.download.return_value = archive(
            "test-plan-report.json", '{"run":{"id":"102"}}'
        )
        with archive("test-plan-digest.jsonl", previous) as bundled, BytesIO() as result:
            digest.collect(github, bundled, datetime.fromisoformat("2026-12-13T02:00:00Z"), result)
            header, report = map(json.loads, result.getvalue().splitlines())
        self.assertEqual(header["end"], "2026-12-13T00:00:00+00:00")
        self.assertEqual(report["artifactId"], 2)

    def test_old_complete_boundary_rejects_expired_pending_report(self):
        previous = '{"start":"2026-12-03T00:00:00Z","end":"2026-12-04T00:00:00Z"}'
        github = Mock(remaining=1000)
        github.artifacts.return_value = [
            artifact(2, "2026-12-07T12:00:00Z"),
            artifact(1, "2026-12-04T00:00:00Z", expired=True),
        ]
        with archive("test-plan-digest.jsonl", previous) as bundled, BytesIO() as result:
            with self.assertRaisesRegex(ValueError, "pending test plan report expired"):
                digest.collect(github, bundled, datetime.fromisoformat("2026-12-13T02:00:00Z"), result)
            self.assertEqual(result.getvalue(), b"")
        github.download.assert_not_called()

    def test_missing_report_from_run_straddling_old_boundary_blocks_collection(self):
        previous = '{"start":"2026-12-03T00:00:00Z","end":"2026-12-04T00:00:00Z"}'
        github = Mock(remaining=1000)
        github.artifacts.return_value = [artifact(2, "2026-12-07T12:00:00Z")]
        github.listing.side_effect = [
            {"total_count": 1, "workflow_runs": [{
                "id": 101, "created_at": "2026-12-03T23:59:00Z",
                "updated_at": "2026-12-04T00:30:00Z", "run_attempt": 1,
            }]},
            {"total_count": 1, "jobs": [{"name": "plan", "conclusion": "success", "steps": [{
                "name": "Upload test plan report", "conclusion": "success",
                "started_at": "2026-12-04T00:00:01Z", "completed_at": "2026-12-04T00:00:03Z",
            }]}]},
        ]
        with archive("test-plan-digest.jsonl", previous) as bundled, BytesIO() as result:
            with self.assertRaisesRegex(ValueError, "missing test plan report.*101"):
                digest.collect(github, bundled, datetime.fromisoformat("2026-12-13T02:00:00Z"), result)
            self.assertEqual(result.getvalue(), b"")
        github.download.assert_not_called()

    def test_uploads_crossing_midnight_use_artifact_time_at_both_boundaries(self):
        previous = (
            '{"start":"2026-12-03T00:00:00Z","end":"2026-12-04T00:00:00Z"}\n'
            '{"createdAt":"2026-12-03T23:59:59Z","artifactId":1,"report":{"run":{"id":"101"}}}'
        )
        github = Mock(remaining=1000)
        github.artifacts.return_value = [artifact(2, "2026-12-13T00:00:01Z")]
        github.listing.side_effect = [
            {"total_count": 2, "workflow_runs": [
                {"id": 102, "created_at": "2026-12-12T23:58:00Z",
                 "updated_at": "2026-12-13T00:30:00Z", "run_attempt": 1},
                {"id": 101, "created_at": "2026-12-03T23:58:00Z",
                 "updated_at": "2026-12-04T00:30:00Z", "run_attempt": 1},
            ]},
            *({"total_count": 1, "jobs": [{"name": "plan", "conclusion": "success", "steps": [{
                "name": "Upload test plan report", "conclusion": "success",
                "started_at": f"2026-12-{day:02}T23:59:58Z",
                "completed_at": f"2026-12-{day + 1:02}T00:00:03Z",
            }]}]} for day in (12, 3)),
        ]
        with archive("test-plan-digest.jsonl", previous) as bundled, BytesIO() as result:
            digest.collect(github, bundled, datetime.fromisoformat("2026-12-13T02:00:00Z"), result)
            header, carried = map(json.loads, result.getvalue().splitlines())
        self.assertEqual(header["end"], "2026-12-13T00:00:00+00:00")
        self.assertEqual(carried["artifactId"], 1)
        github.download.assert_not_called()

    def test_rerun_report_cannot_cover_an_earlier_upload(self):
        github = Mock(remaining=1000)
        report = artifact(1, "2026-12-07T12:00:00Z")
        github.listing.side_effect = [
            {"total_count": 1, "workflow_runs": [{
                "id": 101, "created_at": "2026-12-04T11:59:00Z",
                "updated_at": "2026-12-07T12:30:00Z", "run_attempt": 2,
            }]},
            {"total_count": 2, "jobs": [
                {"name": "plan", "conclusion": "success", "steps": [{
                    "name": "Upload test plan report", "conclusion": "success",
                    "started_at": f"2026-12-0{day}T12:00:00Z",
                    "completed_at": f"2026-12-0{day}T12:00:02Z",
                }]} for day in (7, 4)
            ]},
        ]
        pending = [(datetime.fromisoformat(report["created_at"]), 1, report)]
        with self.assertRaisesRegex(ValueError, "missing test plan report.*101"):
            digest.verify_report_coverage(
                github, pending, datetime.fromisoformat("2026-12-04T00:00:00Z"),
                datetime.fromisoformat("2026-12-13T00:00:00Z"), {},
            )

    def test_coverage_requests_reduce_download_budget(self):
        previous = '{"start":"2026-12-03T00:00:00Z","end":"2026-12-04T00:00:00Z"}'
        github = Mock(remaining=digest.REQUEST_RESERVE + 1)
        github.artifacts.return_value = [artifact(1, "2026-12-07T12:00:00Z")]

        def runs(path, **query):
            self.assertEqual(path, "workflows/backend-web.yml/runs")
            github.remaining -= 1
            return {"total_count": 1, "workflow_runs": [{
                "id": 101, "created_at": "2026-12-07T11:59:00Z",
                "updated_at": "2026-12-07T12:30:00Z", "run_attempt": 1,
            }]}

        github.listing.side_effect = runs
        with archive("test-plan-digest.jsonl", previous) as bundled, BytesIO() as result:
            digest.collect(github, bundled, datetime.fromisoformat("2026-12-13T02:00:00Z"), result)
            self.assertEqual(json.loads(result.getvalue())["end"], "2026-12-07T12:00:00+00:00")
        github.download.assert_not_called()

    def test_incomplete_workflow_listing_blocks_old_boundary(self):
        previous = '{"start":"2026-12-03T00:00:00Z","end":"2026-12-04T00:00:00Z"}'
        github = Mock(remaining=1000)
        github.artifacts.return_value = []
        github.listing.return_value = {"total_count": 1, "workflow_runs": []}
        with archive("test-plan-digest.jsonl", previous) as bundled, BytesIO() as result:
            with self.assertRaisesRegex(ValueError, "incomplete workflow_runs"):
                digest.collect(github, bundled, datetime.fromisoformat("2026-12-13T02:00:00Z"), result)
            self.assertEqual(result.getvalue(), b"")

    def test_deferred_midnight_report_still_has_a_retention_deadline(self):
        github = Mock(remaining=digest.REQUEST_RESERVE)
        github.artifacts.return_value = [artifact(1, "2026-12-06T00:00:00Z")]
        with BytesIO() as first:
            digest.collect(github, None, datetime.fromisoformat("2026-12-07T02:00:00Z"), first)
            checkpoint = first.getvalue()
        github.artifacts.return_value = []
        with archive("test-plan-digest.jsonl", checkpoint) as previous, BytesIO() as result:
            with self.assertRaisesRegex(ValueError, "too old"):
                digest.collect(github, previous, datetime.fromisoformat("2026-12-13T02:00:00Z"), result)

    def test_expired_pending_report_blocks_checkpoint(self):
        github = Mock(remaining=1000)
        github.artifacts.return_value = [artifact(1, "2026-12-12T12:00:00Z", expired=True)]
        with BytesIO() as result:
            with self.assertRaisesRegex(ValueError, "expired"):
                digest.collect(github, None, datetime.fromisoformat("2026-12-13T02:00:00Z"), result)
            self.assertEqual(result.getvalue(), b"")

    def test_report_must_match_source_run(self):
        github = Mock()
        github.download.return_value = archive(
            "test-plan-report.json", '{"run":{"id":"900"}}'
        )
        with self.assertRaisesRegex(ValueError, "report run ID does not match"):
            digest.download_report(github, artifact(3, "2026-12-09T02:00:00Z"))

    def test_rerun_can_carry_its_existing_digest(self):
        github = Mock()
        github.listing.return_value = {"workflow_runs": [{"id": 101}]}
        github.artifacts.return_value = [
            artifact(3, "2026-12-10T03:00:00Z"),
            artifact(2, "2026-12-10T02:00:00Z"),
            artifact(1, "2026-12-09T02:00:00Z"),
        ]
        checkpoint = (
            '{"start":"2026-12-09T00:00:00+00:00","end":"2026-12-10T00:00:00+00:00"}\n'
            '{"createdAt":"2026-12-09T01:00:00Z","artifactId":50}\n'
        )
        with archive("test-plan-digest.jsonl", checkpoint) as bundled, BytesIO() as result:
            github.download.return_value = bundled
            previous = digest.previous_digest(github, "main", 102)
            digest.collect(github, previous, datetime.fromisoformat("2026-12-10T00:00:00Z"), result)
            self.assertEqual(result.getvalue().decode(), checkpoint)
        github.artifacts.assert_called_once_with(digest.DIGEST_NAME)
        github.download.assert_called_once_with(2, digest.DIGEST_LIMIT)


if __name__ == "__main__":
    unittest.main()
