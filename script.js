// N3 Parsing 및 Data Store
const { DataFactory } = N3;
const { namedNode, literal, defaultGraph, quad } = DataFactory;
const parser = new N3.Parser();
const store = new N3.Store();

let network = null;
let nodesArray = [];
let edgesArray = [];

// Prefix 정의 (Turtle 파일과 일치)
const prefixes = {
    ex: 'http://example.org/',
    rdf: 'http://www.w3.org/1999/02/22-rdf-syntax-ns#',
    rdfs: 'http://www.w3.org/2000/01/rdf-schema#'
};

// RDF 데이터 (파일 로딩 문제 해결을 위해 직접 삽입)
const storyData = `
@prefix ex: <http://example.org/> .
@prefix rdf: <http://www.w3.org/1999/02/22-rdf-syntax-ns#> .
@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .

# 중심 인물 (노드)
ex:DragonKing a ex:Character ;
    rdfs:label "용왕" ;
    ex:state "아픔" .

ex:Turtle a ex:Character ;
    rdfs:label "별주부(거북이)" ;
    ex:trait "충성심" .

ex:Rabbit a ex:Character ;
    rdfs:label "토끼" ;
    ex:trait "지혜" .

# 인물 간 관계 (화살표)
ex:DragonKing ex:orders ex:Turtle ;          # 용왕이 별주부에게 명령
              ex:wantsLiverOf ex:Rabbit .     # 용왕이 토끼의 간을 원함

ex:Turtle ex:loyalTo ex:DragonKing ;          # 별주부가 용왕에게 충성
          ex:deceives ex:Rabbit ;             # 별주부가 토끼를 유혹(부귀영화로 속임)
          ex:carries ex:Rabbit .              # 별주부가 토끼를 업고 용궁으로 감

ex:Rabbit ex:deceives ex:DragonKing ;         # 토끼가 용왕을 속임 (간을 두고 왔다고)
          ex:escapesFrom ex:DragonKing ;      # 토끼가 용왕(용궁)으로부터 탈출
          ex:rides ex:Turtle .                # 토끼가 별주부를 타고 육지로 감

# 관계 라벨 정의 (서술어)
ex:orders rdfs:label "명령함" .
ex:wantsLiverOf rdfs:label "간을 원함" .
ex:loyalTo rdfs:label "충성함" .
ex:deceives rdfs:label "속임/유혹함" .
ex:carries rdfs:label "업고 감" .
ex:escapesFrom rdfs:label "탈출함" .
ex:rides rdfs:label "타고 감" .
ex:state rdfs:label "상태" .
ex:trait rdfs:label "특징" .
`;


// RDF 데이터 로드 및 시각화
async function loadRDF() {
    try {
        // 직접 정의된 데이터 사용
        const ttlData = storyData;

        parser.parse(ttlData, (error, quad, prefixes) => {
            if (error) {
                console.error("Parsing Error:", error);
                return;
            }
            if (quad) {
                store.addQuad(quad);
            } else {
                console.log("Parsing complete. Building graph...");
                buildGraph();
            }
        });
    } catch (e) {
        console.error("Failed to parse data:", e);
        addMessage('bot', '데이터를 처리하는 중 오류가 발생했습니다.');
    }
}

function getLabel(term) {
    // rdfs:label 찾기
    const labels = store.getQuads(term, namedNode(prefixes.rdfs + 'label'), null, null);
    if (labels.length > 0) {
        return labels[0].object.value;
    }
    // 없으면 URI fragment 사용
    try {
        const url = new URL(term.value);
        return url.hash.substring(1) || term.value;
    } catch {
        return term.value;
    }
}

function getType(term) {
    const types = store.getQuads(term, namedNode(prefixes.rdf + 'type'), null, null);
    if (types.length > 0) {
        return types[0].object.value;
    }
    return null;
}

function buildGraph() {
    const nodes = new vis.DataSet();
    const edges = new vis.DataSet();
    const processedNodes = new Set();

    // Store 내의 모든 Quad 순회
    store.forEach((quad) => {
        const subj = quad.subject;
        const pred = quad.predicate;
        const obj = quad.object;

        // 1. 화살표가 시작하는 단어와 끝나는 단어가 같으면 제외 (Self-loop 제거)
        if (subj.value === obj.value) return;

        // 2. rdf:type 관계는 그래프 노드/엣지로 표시하지 않음 (이로 인해 영어로 된 Class 노드와 주변 그래프가 사라짐)
        // rdfs:label 관계도 메타데이터이므로 그래프에 별도 노드로 표시하지 않음
        if (pred.value === prefixes.rdf + 'type' || pred.value === prefixes.rdfs + 'label') return;

        // Subject Node 추가
        if (!processedNodes.has(subj.value)) {
            const type = getType(subj);
            nodes.add({
                id: subj.value,
                label: getLabel(subj),
                group: type ? type.split('#').pop() : 'default'
            });
            processedNodes.add(subj.value);
        }

        // Object Node 추가 (Literal이 아닐 경우)
        if (obj.termType === 'NamedNode' && !processedNodes.has(obj.value)) {
            // 타입 확인 (클래스 정의 자체는 노드로 만들지 않음, 인스턴스만)
            // 여기서 ex:Character 같은 클래스 정의도 노드로 뜰 수 있는데, 일단 띄워보자.
            const type = getType(obj);
            nodes.add({
                id: obj.value,
                label: getLabel(obj),
                group: type ? type.split('#').pop() : 'default'
            });
            processedNodes.add(obj.value);
        } else if (obj.termType === 'Literal') {
            // Literal은 속성으로 노드에 보여줄 수도 있지만, 여기선 그래프 연결성을 위해 Literal Node를 만들지 고민.
            // 보통 RDF 시각화에서 Literal은 엣지 끝에 붙이거나 툴팁으로 처리.
            // 여기서는 간단히 노드로 추가해서 연결 관계를 보여줌.
            const literalId = `lit_${Math.random().toString(36).substr(2, 9)}`;
            nodes.add({
                id: literalId,
                label: obj.value,
                group: 'literal',
                shape: 'box',
                font: { size: 12 }
            });
            edges.add({
                from: subj.value,
                to: literalId,
                label: getLabel(pred),
                arrows: 'to',
                font: { align: 'horizontal' },
                color: { color: '#848484' }
            });
            return; // Literal 엣지 추가 후 다음으로
        }

        // Edge 추가
        // rdf:type 등의 메타 데이터는 엣지에서 제외하거나 스타일링을 다르게 할 수 있음
        // 여기서는 모든 관계를 보여줌
        if (pred.value !== prefixes.rdf + 'type') {
            edges.add({
                from: subj.value,
                to: obj.value,
                label: getLabel(pred), // 술어(Predicate)의 한글 라벨 표시
                arrows: 'to',
                font: { align: 'horizontal', color: '#e0e1dd' },
                color: { color: '#a2d2ff' }
            });
        }
    });

    // Network 생성
    const container = document.getElementById('mynetwork');
    const data = { nodes: nodes, edges: edges };
    const options = {
        groups: {
            Story: { color: { background: '#ffd166', border: '#ffc300' }, shape: 'diamond', size: 25 },
            Character: { color: { background: '#118ab2', border: '#0077b6' }, shape: 'dot', size: 20 },
            Event: { color: { background: '#ef476f', border: '#d90429' }, shape: 'star', size: 20 },
            Item: { color: { background: '#9d4edd', border: '#5a189a' }, shape: 'triangle', size: 15 },
            Location: { color: { background: '#9d4edd', border: '#5a189a' }, shape: 'triangle', size: 15 },
            Moral: { color: { background: '#06d6a0', border: '#0096c7' }, shape: 'hexagon', size: 25 },
            literal: { color: { background: '#e9ecef', border: '#ced4da' }, font: { color: '#495057' } }
        },
        nodes: {
            font: { color: '#ffffff', size: 16, strokeWidth: 2, strokeColor: '#000000' }
        },
        edges: {
            color: { color: '#a2d2ff' },
            font: { color: '#e0e1dd', strokeWidth: 0 }
        },
        physics: {
            stabilization: false,
            barnesHut: {
                gravitationalConstant: -2000,
                springConstant: 0.04,
                springLength: 95
            }
        }
    };

    network = new vis.Network(container, data, options);

    nodesArray = nodes;
    edgesArray = edges;
}

// ----------------------------------------------------------------
// Chatbot Logic
// ----------------------------------------------------------------

function handleKeyPress(e) {
    if (e.key === 'Enter') {
        sendMessage();
    }
}

function setInput(text) {
    document.getElementById('user-input').value = text;
    sendMessage();
}

function sendMessage() {
    const inputField = document.getElementById('user-input');
    const text = inputField.value.trim();
    if (!text) return;

    addMessage('user', text);
    inputField.value = '';

    // "AI" 응답 생성 (1초 딜레이 연출)
    setTimeout(() => {
        const reply = generateReply(text);
        addMessage('bot', reply);
    }, 500);
}

function addMessage(sender, text) {
    const chatWindow = document.getElementById('chat-window');
    const msgDiv = document.createElement('div');
    msgDiv.className = `message ${sender}`;

    // Avatar
    if (sender === 'bot') {
        const avatar = document.createElement('div');
        avatar.className = 'avatar';
        avatar.textContent = '🐢';
        msgDiv.appendChild(avatar);
    }

    const textDiv = document.createElement('div');
    textDiv.className = 'text';
    textDiv.textContent = text;

    msgDiv.appendChild(textDiv);
    chatWindow.appendChild(msgDiv);
    chatWindow.scrollTop = chatWindow.scrollHeight;
}

// 간단한 키워드 매칭 "AI"
function generateReply(question) {
    const q = question.toLowerCase();

    // 1. 필요한 것 (needs)
    if (q.includes('필요') || q.includes('원하') || q.includes('구하')) {
        if (q.includes('용왕')) {
            focusNode(prefixes.ex + 'RabbitLiver');
            return '용왕님은 병을 치료하기 위해 "토끼의 간"이 필요했습니다.';
        }
        if (q.includes('별주부') || q.includes('자라')) {
            return '별주부는 용왕님의 명을 받아 토끼를 구하러 가야 했습니다.';
        }
    }

    // 2. 누가 (Character)
    if (q.includes('누가') || q.includes('주인공') || q.includes('인물')) {
        focusNode(prefixes.ex + 'Character');
        return '이 이야기에는 용왕, 별주부(자라), 그리고 지혜로운 토끼가 나옵니다.';
    }

    // 3. 교훈 (Moral)
    if (q.includes('교훈') || q.includes('배울') || q.includes('의미')) {
        focusNode(prefixes.ex + 'Wisdom');
        return '이 이야기의 교훈은 위기 상황에서도 침착함을 잃지 않는 "지혜"입니다.';
    }

    // 4. 결과 (Escaped)
    if (q.includes('결과') || q.includes('끝') || q.includes('어떻게 됐')) {
        focusNode(prefixes.ex + 'Escape');
        return '토끼는 기지를 발휘해 간을 육지에 두고 왔다고 거짓말을 하여 용궁을 탈출했습니다.';
    }

    // 5. 토끼 특징
    if (q.includes('토끼')) {
        focusNode(prefixes.ex + 'Rabbit');
        return '토끼는 육지에 살며, 지혜롭고 빠릅니다. 용궁에 잡혀갔지만 꾀를 내어 탈출했습니다.';
    }

    // 6. 용왕 특징
    if (q.includes('용왕')) {
        focusNode(prefixes.ex + 'DragonKing');
        return '용왕은 용궁의 왕으로, 병에 걸려 토끼의 간을 원했습니다.';
    }

    return '죄송해요, 제가 잘 모르는 내용이에요. "용왕이 무엇이 필요했나요?" 같은 질문을 해보시겠어요?';
}

function focusNode(nodeId) {
    if (!network) return;

    // N3 Store에서 해당 ID가 있는지 확인하거나, 전체 스캔
    // 여기서는 nodeId가 정확히 전달된다고 가정 (URI)

    // Vis.js animation
    // 만약 nodeId가 URI 형태가 아니라면, 매칭되는 노드를 찾아야 함.
    // 여기서는 단순화를 위해 정확한 ID 매핑을 시도하거나, 라벨 매칭 시도

    let targetId = nodeId;

    // nodeId가 없는 경우(일반 키워드 검색 등), 라벨 검색
    if (!nodesArray || typeof nodesArray.get !== 'function') return;
    const allNodes = nodesArray.get();
    const found = allNodes.find(n => n.id === nodeId || n.label.includes(nodeId));

    if (found) {
        network.selectNodes([found.id]);
        network.focus(found.id, {
            scale: 1.2,
            animation: {
                duration: 1000,
                easingFunction: 'easeInOutQuad'
            }
        });
    }
}

// 초기 로드
window.onload = loadRDF;
