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
        github = Mock()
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
