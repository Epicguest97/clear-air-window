"""Storage: DynamoDB in AWS, or a JSON file for local development.

Set STORE=dynamo (default in Lambda) with STATIONS_TABLE / READINGS_TABLE /
GROUNDS_TABLE, or STORE=file with STORE_PATH=path/to/store.json.
"""
import json
import os
import threading
import time
from datetime import datetime, timedelta, timezone
from decimal import Decimal

READING_TTL_DAYS = 14


def _to_dynamo(obj):
    if isinstance(obj, float):
        return Decimal(str(obj))
    if isinstance(obj, dict):
        return {k: _to_dynamo(v) for k, v in obj.items() if v is not None}
    if isinstance(obj, list):
        return [_to_dynamo(v) for v in obj]
    return obj


def _from_dynamo(obj):
    if isinstance(obj, Decimal):
        return int(obj) if obj == obj.to_integral_value() else float(obj)
    if isinstance(obj, dict):
        return {k: _from_dynamo(v) for k, v in obj.items()}
    if isinstance(obj, list):
        return [_from_dynamo(v) for v in obj]
    return obj


class DynamoRepo:
    def __init__(self):
        import boto3

        ddb = boto3.resource("dynamodb")
        self.stations = ddb.Table(os.environ["STATIONS_TABLE"])
        self.readings = ddb.Table(os.environ["READINGS_TABLE"])
        self.grounds = ddb.Table(os.environ["GROUNDS_TABLE"])

    def _scan(self, table):
        items, kwargs = [], {}
        while True:
            resp = table.scan(**kwargs)
            items.extend(resp.get("Items", []))
            if "LastEvaluatedKey" not in resp:
                return [_from_dynamo(i) for i in items]
            kwargs["ExclusiveStartKey"] = resp["LastEvaluatedKey"]

    def list_stations(self):
        return self._scan(self.stations)

    def put_station(self, st):
        self.stations.put_item(Item=_to_dynamo(st))

    def list_grounds(self):
        return self._scan(self.grounds)

    def put_ground(self, g):
        self.grounds.put_item(Item=_to_dynamo(g))

    def delete_ground(self, gid):
        self.grounds.delete_item(Key={"id": gid})

    def put_readings(self, station_id, readings):
        """readings: list of (ts_iso, value)."""
        expires = int(time.time()) + READING_TTL_DAYS * 86400
        with self.readings.batch_writer(overwrite_by_pkeys=["station_id", "ts"]) as bw:
            for ts, v in readings:
                bw.put_item(Item=_to_dynamo({"station_id": station_id, "ts": ts, "value": float(v), "expires_at": expires}))

    def get_readings(self, station_id, since_iso):
        from boto3.dynamodb.conditions import Key

        items, kwargs = [], {
            "KeyConditionExpression": Key("station_id").eq(station_id) & Key("ts").gte(since_iso)
        }
        while True:
            resp = self.readings.query(**kwargs)
            items.extend(resp.get("Items", []))
            if "LastEvaluatedKey" not in resp:
                break
            kwargs["ExclusiveStartKey"] = resp["LastEvaluatedKey"]
        return [(i["ts"], float(i["value"])) for i in items]


class FileRepo:
    _lock = threading.Lock()

    def __init__(self, path):
        self.path = path
        if not os.path.exists(path):
            self._save({"stations": {}, "grounds": {}, "readings": {}})

    def _load(self):
        with open(self.path) as f:
            return json.load(f)

    def _save(self, data):
        tmp = self.path + ".tmp"
        with open(tmp, "w") as f:
            json.dump(data, f)
        os.replace(tmp, self.path)

    def _update(self, fn):
        with self._lock:
            data = self._load()
            fn(data)
            self._save(data)

    def list_stations(self):
        return list(self._load()["stations"].values())

    def put_station(self, st):
        self._update(lambda d: d["stations"].__setitem__(st["id"], st))

    def list_grounds(self):
        return list(self._load()["grounds"].values())

    def put_ground(self, g):
        self._update(lambda d: d["grounds"].__setitem__(g["id"], g))

    def delete_ground(self, gid):
        self._update(lambda d: d["grounds"].pop(gid, None))

    def put_readings(self, station_id, readings):
        cutoff = (datetime.now(timezone.utc) - timedelta(days=READING_TTL_DAYS)).isoformat()

        def fn(d):
            cur = dict(d["readings"].get(station_id, []))
            for ts, v in readings:
                cur[ts] = float(v)
            d["readings"][station_id] = sorted([[t, v] for t, v in cur.items() if t >= cutoff])

        self._update(fn)

    def get_readings(self, station_id, since_iso):
        return [(t, v) for t, v in self._load()["readings"].get(station_id, []) if t >= since_iso]


_repo = None


def get_repo():
    global _repo
    if _repo is None:
        if os.environ.get("STORE", "dynamo") == "file":
            _repo = FileRepo(os.environ.get("STORE_PATH", "store.json"))
        else:
            _repo = DynamoRepo()
    return _repo
