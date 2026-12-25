from fastapi.testclient import TestClient
from main import app
from engine import Engine, demo_data
import pytest

client=TestClient(app)


def test_scenario_is_read_only_and_revision_bound():
    client.post('/api/demo')
    before = client.get('/api/dashboard').json()
    order = before['orders'][0]
    payload = {key: order[key] for key in ('order_id', 'workload', 'promised_days', 'distance_km')}
    payload['expected'] = before['revision']
    assert client.post('/api/scenario', json=payload).json() == order
    changed = client.post('/api/scenario', json=dict(payload, promised_days=12)).json()
    assert changed['delivery_date'] != order['delivery_date']
    assert 'promised_days' in changed['outside_range']
    for change, status in [({'workload': 2}, 422), ({'promised_days': 0}, 422),
                           ({'risk': 0}, 422), ({'expected': 'old'}, 409), ({'order_id': 'missing'}, 404)]:
        assert client.post('/api/scenario', json=dict(payload, **change)).status_code == status
    assert client.get('/api/dashboard').json() == before


def test_distribution_gaps_with_ties_and_empty_queue():
    engine = Engine()
    frame = demo_data()
    frame.loc[:639, 'quantity'] = 10
    frame.loc[640:, 'quantity'] = 20
    engine.fit(frame, 'test')
    assert engine.distribution_gaps() == {}
    engine.orders = engine.predict(frame.iloc[[0, 1, 640, 641]])
    assert engine.distribution_gaps()['quantity'] == .5
    engine.orders = engine.predict(frame.iloc[640:])
    assert engine.distribution_gaps()['quantity'] == 1

def test_dashboard_and_demo():
    assert client.post('/api/demo').status_code==200
    body=client.get('/api/dashboard').json()
    assert len(body['orders'])==40
    assert body['metrics']['train_rows']==640
    assert all(0<=x['risk']<=1 for x in body['orders'])
def test_upload_and_training():
    assert client.post('/api/train',files={'file':('data.csv',demo_data().to_csv(index=False),'text/csv')}).status_code==200
    assert client.get('/api/dashboard').json()['orders']==[]
    assert client.post('/api/brief').json()['source']=='fallback'
    result=client.post('/api/orders',files={'file':('orders.csv',demo_data(10).drop(columns='delayed').to_csv(index=False),'text/csv')})
    assert result.json()['count']==10
    assert client.post('/api/explain/missing').status_code==404
def test_bad_data_preserves_model():
    e=Engine(); old=e.model
    bad=demo_data(); bad.loc[0,'workload']=2
    with pytest.raises(ValueError): e.fit(bad,'bad')
    assert e.model is old
    assert client.post('/api/orders',files={'file':('bad.csv','x\n1','text/csv')}).status_code==422
def test_no_target_leakage():
    e=Engine(); frame=demo_data(10)
    original=e.predict(frame); frame['delayed']=1-frame.delayed
    assert original==e.predict(frame)

def test_csv_preserves_order_ids(monkeypatch):
    monkeypatch.setenv('OLLAMA_URL', 'http://127.0.0.1:1')
    client.post('/api/demo')
    for ids in (['001', '1'], ['NA', 'branch/001']):
        frame = demo_data(2).assign(order_id=ids)
        upload = client.post('/api/orders', files={'file': ('orders.csv', frame.to_csv(index=False))})
        assert upload.status_code == 200
        orders = client.get('/api/dashboard').json()['orders']
        assert {order['order_id'] for order in orders} == set(ids)

    explanation = client.post('/api/explain/branch%2F001')
    assert explanation.status_code == 200
    assert explanation.json()['source'] == 'fallback'

def test_delivery_dates_are_shared_and_out_of_range_upload_preserves_orders(monkeypatch):
    monkeypatch.setenv('OLLAMA_URL', 'http://127.0.0.1:1')
    client.post('/api/demo')
    frame = demo_data(1).assign(order_date='2024-02-28', promised_days=1.5)
    upload = client.post('/api/orders', files={'file': ('orders.csv', frame.to_csv(index=False))})
    assert upload.status_code == 200
    orders = client.get('/api/dashboard').json()['orders']
    assert orders[0]['delivery_date'] == '2024-02-29'
    plan = client.post('/api/schedule-plan').json()
    assert '2024-02-29' in plan['text']

    frame['promised_days'] = 10_000_000
    upload = client.post('/api/orders', files={'file': ('orders.csv', frame.to_csv(index=False))})
    assert upload.status_code == 422
    assert client.get('/api/dashboard').json()['orders'] == orders

def test_ollama_fallback(monkeypatch):
    monkeypatch.setenv('OLLAMA_URL','http://127.0.0.1:1')
    client.post('/api/demo')
    order=client.get('/api/dashboard').json()['orders'][0]
    assert client.post('/api/explain/'+order['order_id']).json()['source']=='fallback'
    english=client.post('/api/explain/'+order['order_id'],params={'lang':'en'}).json()
    assert english['source']=='fallback'
    assert 'Ollama is unavailable' in english['text']


@pytest.mark.parametrize('payload', [[], {'response': None}, {'response': 123}, {'response': '  '}])
def test_invalid_ollama_response_uses_fallback(monkeypatch, payload):
    import httpx

    async def invalid_response(self, url, **kwargs):
        return httpx.Response(200, json=payload, request=httpx.Request('POST', url))

    monkeypatch.setattr(httpx.AsyncClient, 'post', invalid_response)
    client.post('/api/demo')
    assert client.post('/api/brief').json()['source'] == 'fallback'


def test_portfolio_brief_fallback(monkeypatch):
    monkeypatch.setenv('OLLAMA_URL','http://127.0.0.1:1')
    client.post('/api/demo')
    turkish=client.post('/api/brief').json()
    english=client.post('/api/brief',params={'lang':'en'}).json()
    assert turkish['source']=='fallback'
    assert '40 açık siparişin' in turkish['text']
    assert english['source']=='fallback'
    assert '40 open orders' in english['text']
    assert 'Tedarikçi' not in english['text']

def test_schedule_plan_fallback_and_ollama(monkeypatch):
    import main
    monkeypatch.setenv('OLLAMA_URL','http://127.0.0.1:1')
    client.post('/api/demo')
    fallback=client.post('/api/schedule-plan').json()
    assert fallback['source']=='fallback'
    assert '40 açık sipariş' in fallback['text']
    assert 'Önce ' in fallback['text']

    async def fake_generate(prompt, num_predict):
        assert 'priority_dates' in prompt
        assert 'capacity overload' in prompt
        return 'Genel durum: tamam.'

    monkeypatch.setattr(main,'ollama_generate',fake_generate)
    generated=client.post('/api/schedule-plan',params={'lang':'en'}).json()
    assert generated=={'source':'ollama','text':'Genel durum: tamam.'}

def test_schedule_plan_without_orders():
    client.post('/api/train',files={'file':('data.csv',demo_data().to_csv(index=False),'text/csv')})
    response=client.post('/api/schedule-plan').json()
    assert response=={'source':'fallback','text':'Teslimat planı için açık sipariş bulunmuyor.'}


def test_preview_commit_and_undo():
    client.post('/api/demo')
    before = client.get('/api/dashboard').json()
    frame = demo_data(3).assign(order_id=['001', 'NA', 'A;B'])
    files = {'file': ('orders.csv', frame.to_csv(index=False, sep=';', decimal=','))}
    preview = client.post('/api/orders?preview=true', files=files).json()
    assert preview['current'] == 40
    assert preview['high'] + preview['medium'] + preview['low'] == preview['count'] == 3
    assert client.get('/api/dashboard').json() == before
    params = {'expected': preview['revision']}
    assert client.post('/api/orders', params=params, files=files).status_code == 200
    after = client.get('/api/dashboard').json()
    assert after['can_undo']
    assert {row['order_id'] for row in after['orders']} == {'001', 'NA', 'A;B'}
    assert client.post('/api/orders', params=params, files=files).status_code == 409
    assert client.post('/api/orders/undo', params=params).status_code == 409
    assert client.post('/api/orders/undo', params={'expected': after['revision']}).status_code == 200
    restored = client.get('/api/dashboard').json()
    assert restored['orders'] == before['orders']
    assert not restored['can_undo']


def test_csv_diagnostics_preserve_state():
    before = client.get('/api/dashboard').json()
    frame = demo_data(2).assign(workload=[2, .2], order_date=['2024-01-01', 'bad'])
    for path in ['/api/train', '/api/orders']:
        response = client.post(path, files={'file': ('bad.csv', frame.to_csv(index=False))})
        assert response.status_code == 422
        detail = response.json()['detail']
        assert 'Kayıt 1, workload' in detail and 'Kayıt 2, order_date' in detail
    for content in ['a,a\n1,2', 'a,b\n1,2,3']:
        assert client.post('/api/orders', files={'file': ('bad.csv', content)}).status_code == 422
    assert client.get('/api/dashboard').json() == before


def test_diagnostic_boundaries_and_missing_bands():
    from engine import model_diagnostics
    report = model_diagnostics(demo_data(4), [0, 1, 0, 1], [0, .2, .65, 1])
    assert [band['count'] for band in report['bands']] == [1, 1, 0, 1, 1]
    assert report['bands'][2]['observed'] is None
    assert report['bands'][1]['observed'] == 1
    assert report['bands'][3]['predicted'] == .65
    assert next(row for row in report['thresholds'] if row['percent'] == 65) == {
        'percent': 65, 'hits': 1, 'false_alarms': 1, 'missed': 1,
    }


def test_training_ranges_exclude_test_data():
    engine = Engine()
    frame = demo_data()
    frame.loc[640:, 'quantity'] = 500
    metrics = engine.fit(frame, 'test')
    report = metrics['diagnostics']
    assert report['ranges']['quantity'][1] == frame.iloc[:640].quantity.max()
    assert sum(band['count'] for band in report['bands']) == metrics['test_rows']
    orders = engine.predict(frame.iloc[[0, 640]])
    assert {row['order_id']: row['outside_range'] for row in orders} == {
        'ORD-1000': [], 'ORD-1640': ['quantity'],
    }


def test_merge_preview_commit_undo():
    client.post('/api/demo')
    before = client.get('/api/dashboard').json()
    frame = demo_data(2).assign(order_id=['ORD-1000', '001'], quantity=200)
    files = {'file': ('orders.csv', frame.to_csv(index=False))}
    params = {'mode': 'merge', 'expected': before['revision']}
    preview = client.post('/api/orders', params=dict(params, preview=True), files=files).json()
    assert [preview[k] for k in ('added', 'updated', 'removed', 'unchanged')] == [1, 1, 0, 39]
    assert preview['count'] == 41 and preview['outside_range'] >= 2
    assert client.get('/api/dashboard').json() == before
    assert client.post('/api/orders', params=params, files=files).json()['count'] == 41
    after = client.get('/api/dashboard').json()
    assert [r['risk'] for r in after['orders']] == sorted((r['risk'] for r in after['orders']), reverse=True)
    assert sum(r['quantity'] == 200 for r in after['orders']) == 2
    assert client.post('/api/orders/undo', params={'expected': after['revision']}).is_success
    assert client.get('/api/dashboard').json()['orders'] == before['orders']


def test_rescore_and_stale_writes():
    client.post('/api/demo')
    before = client.get('/api/dashboard').json()
    files = {'file': ('training.csv', demo_data(seed=87).to_csv(index=False))}
    params = {'expected': before['revision']}
    assert client.post('/api/train', params=dict(params, keep_orders=True), files=files).is_success
    after = client.get('/api/dashboard').json()
    assert {r['order_id'] for r in after['orders']} == {r['order_id'] for r in before['orders']}
    assert after['orders'] != before['orders']
    assert not after['can_undo']
    assert client.post('/api/train', params=params, files=files).status_code == 409
    assert client.post('/api/demo', params=params).status_code == 409
    assert client.get('/api/dashboard').json() == after
