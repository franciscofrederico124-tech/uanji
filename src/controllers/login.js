
import { timingSafeEqual } from 'node:crypto';

function safeCompare(value1, value2) {
    const buffer1 = Buffer.from(value1, 'utf8');
    const buffer2 = Buffer.from(value2, 'utf8');

    if (buffer1.length !== buffer2.length) {
        return false;
    }

    return timingSafeEqual(buffer1, buffer2);
}

export default async function login(req, res) {
    try {
        if (req.session?.authenticated) {
            return res.redirect('/dashboard');
        }
        
        const { username, password } = req.body;

        // Validar os tipos dos dados
        if (
            typeof username !== 'string' ||
            typeof password !== 'string'
        ) {
            return res.status(400).json({
                success: false,
                message: 'Email ou palavra-passe incorrectos.'
            });
        }

        const cleanUsername = username.trim();

        // Validar os campos
        if (
            cleanUsername.length <= 5 ||
            !password.trim() ||
            password.length < 6
        ) {
            return res.status(401).json({
                success: false,
                message: 'Email ou palavra-passe incorrectos.'
            });
        }

        // Obter credenciais do ambiente
        const envUser = process.env.UANJI_USER;
        const envPass = process.env.UANJI_PASS;

        if (!envUser || !envPass) {
            console.error(
                'Credenciais UANJI_USER ou UANJI_PASS não configuradas.'
            );

            return res.status(500).json({
                success: false,
                message: 'Serviço de autenticação indisponível.'
            });
        }

        // Comparar credenciais
        const validUser = safeCompare(cleanUsername, envUser);
        const validPass = safeCompare(password, envPass);

        // Mensagem genérica para qualquer credencial incorrecta
        if (!validUser || !validPass) {
            return res.status(401).json({
                success: false,
                message: 'Email ou palavra-passe incorrectos.'
            });
        }

        // Criar uma nova sessão
        req.session.regenerate((error) => {
            if (error) {
                console.error('Erro ao criar sessão:', error);

                return res.status(500).json({
                    success: false,
                    message: 'Não foi possível iniciar a sessão.'
                });
            }

            req.session.authenticated = true;
            req.session.username = cleanUsername;

            // Guardar sessão
            req.session.save((error) => {
                if (error) {
                    console.error('Erro ao guardar sessão:', error);

                    return res.status(500).json({
                        success: false,
                        message: 'Não foi possível guardar a sessão.'
                    });
                }

                return res.status(200).json({
                    success: true,
                    message: 'Autenticação efectuada com sucesso.',
                    redirect: '/dashboard'
                });
            });
        });

    } catch (error) {
        console.error('Erro no login:', error);

        return res.status(500).json({
            success: false,
            message: 'Ocorreu um erro interno. Tente novamente.'
        });
    }
}
