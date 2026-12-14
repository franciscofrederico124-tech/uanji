
const form = document.querySelector('#loginForm');

const username = document.querySelector('#username');
const password = document.querySelector('#password');

const togglePassword = document.querySelector('#togglePassword');
const passwordIcon = document.querySelector('#passwordIcon');

const button = document.querySelector('#loginButton');
const buttonText = document.querySelector('#buttonText');
const spinner = document.querySelector('#loadingSpinner');
const feedback = document.querySelector('#feedback');

// Configuração das badges
const feedbackTypes = {
    danger: {
        background: '#FEF3F2',
        color: '#B42318'
    },

    success: {
        background: '#ECFDF3',
        color: '#067647'
    },

    warning: {
        background: '#FFFAEB',
        color: '#B54708'
    },

    info: {
        background: '#EFF8FF',
        color: '#175CD3'
    }
};

// Mostrar / ocultar palavra-passe
togglePassword.addEventListener('click', () => {
    const hidden = password.type === 'password';

    password.type = hidden ? 'text' : 'password';
    passwordIcon.textContent = hidden ? '◎' : '◉';

    togglePassword.setAttribute(
        'aria-label',
        hidden ? 'Ocultar palavra-passe' : 'Mostrar palavra-passe'
    );
});

// Mostrar feedback em formato de badge
function showFeedback(message, type = 'danger') {
    const config = feedbackTypes[type] || feedbackTypes.danger;

    feedback.replaceChildren();

    const badge = document.createElement('span');

    badge.textContent = message;

    badge.style.cssText = `
        display: inline-block;
        padding: 5px 9px;
        border-radius: 6px;
        background: ${config.background};
        color: ${config.color};
        font-size: 12px;
        font-weight: 500;
        line-height: 1.4;
        max-width: 100%;
        overflow-wrap: anywhere;
    `;

    feedback.append(badge);

    feedback.classList.remove('d-none');

    feedback.style.cssText = `
        display: block;
        margin-top: 12px;
        width: 100%;
    `;

    feedback.setAttribute(
        'role',
        type === 'danger' ? 'alert' : 'status'
    );
}

// Limpar feedback
function clearFeedback() {
    feedback.replaceChildren();
    feedback.classList.add('d-none');
}

// Estado do botão
function setLoading(loading) {
    button.disabled = loading;

    buttonText.textContent = loading
        ? 'A verificar...'
        : 'Entrar';

    spinner.classList.toggle('d-none', !loading);
}

// Submissão do formulário
form.addEventListener('submit', async (event) => {
    event.preventDefault();

    if (button.disabled) return;

    const usernameValue = username.value.trim();
    const passwordValue = password.value;

    clearFeedback();

    // Validação
    if (
        !usernameValue ||
        usernameValue.length <= 5 ||
        !passwordValue.trim() ||
        passwordValue.length < 6
    ) {
        showFeedback(
            'Email ou palavra-passe incorrectos.',
            'danger'
        );

        if (!usernameValue || usernameValue.length <= 5) {
            username.focus();
        } else {
            password.focus();
        }

        return;
    }

    setLoading(true);

    showFeedback(
        'A verificar as suas credenciais...',
        'info'
    );

    try {
        const response = await fetch('/login', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Accept': 'application/json'
            },
            body: JSON.stringify({
                username: usernameValue,
                password: passwordValue
            })
        });

        let data;

        try {
            data = await response.json();
        } catch {
            throw new Error('Resposta inválida do servidor.');
        }

        if (!response.ok) {
            showFeedback(
                data.message || 'Email ou palavra-passe incorrectos.',
                response.status >= 500 ? 'warning' : 'danger'
            );

            return;
        }

        showFeedback(
            data.message || 'Autenticação efectuada com sucesso.',
            'success'
        );

        if (data.redirect) {
            window.location.href = data.redirect;
        }

    } catch (error) {
        console.error('Erro no login:', error);

        showFeedback(
            'Não foi possível estabelecer ligação ao servidor.',
            'danger'
        );

    } finally {
        setLoading(false);
    }
});