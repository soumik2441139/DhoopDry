from unittest.mock import MagicMock
from uuid import uuid4

import pytest
from botocore.exceptions import ClientError

from app.schemas.generated import AnalysisRequest
from app.workers.jobs import AnalysisJobs, JobConflict


def test_submission_reuses_job_and_fifo_deduplication_key():
    jobs = AnalysisJobs.__new__(AnalysisJobs)
    jobs.table = MagicMock()
    jobs.sqs = MagicMock()
    jobs.queue = "test-queue"
    body = AnalysisRequest(location={"latitude": 0, "longitude": 0}, forecast_hours=24, spots=[])
    key = str(uuid4())
    accepted = jobs.submit(body, key)
    saved = jobs.table.put_item.call_args.kwargs["Item"]
    jobs.table.put_item.side_effect = ClientError({"Error": {"Code": "ConditionalCheckFailedException"}}, "PutItem")
    jobs.table.get_item.return_value = {"Item": saved}
    assert jobs.submit(body, key).job_id == accepted.job_id
    for call in jobs.sqs.send_message.call_args_list:
        assert call.kwargs["MessageDeduplicationId"] == accepted.job_id
    with pytest.raises(JobConflict):
        jobs.submit(body.model_copy(update={"forecast_hours": 48}), key)
    assert jobs.sqs.send_message.call_count == 2
