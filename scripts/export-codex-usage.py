"""Emit a dry-run Portfolio Codex import packet from completed worker logs."""
import argparse
import json
import re
from datetime import datetime
from pathlib import Path
from uuid import UUID

TOKEN_FIELDS = {
    'input_tokens': 'input_tokens',
    'output_tokens': 'output_tokens',
    'cached_tokens': 'cached_input_tokens',
    'reasoning_tokens': 'reasoning_output_tokens',
    'total_tokens': 'total_tokens',
}


def summarize(path):
    session_id, timestamp, usage = None, None, None
    settings = set()
    with path.open() as log:
        for line in log:
            event = json.loads(line)
            payload = event.get('payload') or {}
            if event.get('type') == 'session_meta':
                session_id = str(UUID(payload['id']))
            elif event.get('type') == 'turn_context':
                settings.add((payload.get('model'), payload.get('effort')))
            elif event.get('type') == 'event_msg' and payload.get('type') == 'token_count':
                total = (payload.get('info') or {}).get('total_token_usage')
                if total:
                    usage = total
                    timestamp = event['timestamp']

    if not session_id or not usage or len(settings) != 1:
        raise ValueError('Expected one worker session, one model/effort pair and cumulative usage')
    model, effort = settings.pop()
    if not isinstance(model, str) or not re.fullmatch(r'gpt-[a-z0-9.-]+', model):
        raise ValueError('Missing or invalid model')
    if effort not in {'low', 'medium', 'high', 'xhigh', 'max', 'ultra', 'persistent'}:
        raise ValueError('Missing or invalid reasoning effort')
    if datetime.fromisoformat(timestamp.replace('Z', '+00:00')).tzinfo is None:
        raise ValueError('Expected a timestamp with a timezone')
    counts = {target: usage[source] for target, source in TOKEN_FIELDS.items()}
    if any(type(count) is not int or count < 0 for count in counts.values()):
        raise ValueError('Invalid token count')
    if counts['cached_tokens'] > counts['input_tokens'] or counts['reasoning_tokens'] > counts['output_tokens']:
        raise ValueError('Invalid cached or reasoning token subtotal')
    return {'session_id': session_id, 'occurred_at': timestamp, 'model': model,
            'reasoning_effort': effort, **counts}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('worker_logs', nargs='+', type=Path)
    args = parser.parse_args()
    sessions = {}
    try:
        for path in args.worker_logs:
            row = summarize(path)
            previous = sessions.setdefault(row['session_id'], row)
            if previous != row:
                raise ValueError('Conflicting summaries for the same worker session')
        if len(sessions) > 100:
            raise ValueError('Portfolio accepts at most 100 sessions per packet')
    except (OSError, ValueError, KeyError, TypeError, AttributeError) as exc:
        parser.error(f'Cannot export worker usage ({type(exc).__name__}). Check the input logs.')
    print(json.dumps({'dryRun': True, 'sourceFiles': [{
        'kind': 'codex_session_json', 'text': json.dumps({'sessions': list(sessions.values())}),
    }]}, indent=2))


if __name__ == '__main__':
    main()
